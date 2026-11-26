/**
 * PptxGenJS: Media Methods
 */

import { EMU, IMG_BROKEN } from './core-enums'
import { PresSlide, SlideLayout, ISlideRelMedia } from './core-interfaces'

// 1x1 transparent PNG used as a silent placeholder when media fails to load.
// Chosen over the visible `IMG_BROKEN` icon so a single broken asset doesn't
// visually disrupt the slide — the failure is surfaced via console.warn instead.
const IMG_LOAD_FAIL_PLACEHOLDER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='
/** HTTP 重定向最大次数 */
const MAX_HTTP_REDIRECTS = 5
/** Node 侧拉取远程媒体的单次请求超时时间（毫秒） */
const HTTP_REQUEST_TIMEOUT_MS = 30000
/** HTTP 重定向状态码下界（含） */
const HTTP_STATUS_REDIRECT_MIN = 300
/** HTTP 重定向状态码上界（不含） */
const HTTP_STATUS_REDIRECT_MAX = 400
/** HTTP 错误状态码下界（含） */
const HTTP_STATUS_ERROR_MIN = 400
/** 将 EMU 换算为像素时的标准屏幕 DPI */
const SVG_PREVIEW_DEFAULT_DPI = 96
/** librsvg 基础解析 DPI */
const SVG_PREVIEW_BASE_DENSITY = 72
/** SVG 转 PNG 预览的超采样倍率，确保圆角徽章与细线条在高分屏下清晰 */
const SVG_PREVIEW_RASTER_SCALE = 2
/** SVG 转 PNG 预览的最小像素边长 */
const SVG_PREVIEW_MIN_PX = 1
/** SVG 转 PNG 预览的最大像素边长，避免超大画布导致内存膨胀 */
const SVG_PREVIEW_MAX_PX = 2048

interface MediaFetchSuccess {
	ok: true
	base64: string
}

interface MediaFetchFailure {
	ok: false
	reason: string
}

type MediaFetchResult = MediaFetchSuccess | MediaFetchFailure

/** 单次导出流程共享的媒体编码上下文，用于跨页复用远程下载与 SVG 预览光栅化结果 */
export interface MediaEncodeContext {
	urlCache: Map<string, Promise<MediaFetchResult>>
	svgPngCache: Map<string, Promise<string | null>>
}

type SharpFactory = (input: Buffer, options?: { density?: number }) => {
	resize: (
		widthOrOptions: number | { width?: number, height?: number, fit?: string, withoutEnlargement?: boolean },
		height?: number,
		options?: { fit?: string, withoutEnlargement?: boolean }
	) => { png: () => { toBuffer: () => Promise<Buffer> } }
	png: () => { toBuffer: () => Promise<Buffer> }
}

let cachedSharpPromise: Promise<SharpFactory | null> | null = null
let hasWarnedMissingSharp = false

/**
 * 创建单次导出复用的媒体编码上下文
 */
export function createMediaEncodeContext(): MediaEncodeContext {
	return {
		urlCache: new Map<string, Promise<MediaFetchResult>>(),
		svgPngCache: new Map<string, Promise<string | null>>(),
	}
}

/**
 * 在 Node 环境下按需加载 sharp，用于将 SVG 渲染为兼容 Office/WPS/Aspose 的 PNG 预览图
 */
async function loadNodeSharp(): Promise<SharpFactory | null> {
	if (!cachedSharpPromise) {
		cachedSharpPromise = (async () => {
			try {
				const sharpMod = await import('sharp')
				const factory = (sharpMod?.default || sharpMod) as unknown as SharpFactory
				return typeof factory === 'function' ? factory : null
			} catch (ex) {
				if (!hasWarnedMissingSharp) {
					hasWarnedMissingSharp = true
					console.warn(`WARN: Node sharp unavailable for SVG PNG preview fallback (${String(ex)})`)
				}
				return null
			}
		})()
	}
	return await cachedSharpPromise
}

/**
 * 将 data URI 或原始 SVG 字符串解码为 UTF-8 Buffer
 */
function decodeSvgDataToBuffer(rawData: string): Buffer | null {
	if (!rawData || typeof rawData !== 'string') return null
	const trimmed = rawData.trim()
	if (!trimmed) return null

	if (trimmed.startsWith('<')) {
		return Buffer.from(trimmed, 'utf8')
	}

	const commaIdx = trimmed.indexOf(',')
	if (commaIdx < 0) {
		return Buffer.from(trimmed, 'base64')
	}

	const header = trimmed.slice(0, commaIdx).toLowerCase()
	const payload = trimmed.slice(commaIdx + 1)
	if (header.includes(';base64')) {
		return Buffer.from(payload, 'base64')
	}
	try {
		return Buffer.from(decodeURIComponent(payload), 'utf8')
	} catch {
		return Buffer.from(payload, 'utf8')
	}
}

/**
 * 判断 SVG 根节点是否显式声明了数值型 width 与 height 属性
 */
function hasExplicitSvgDimensions(svgText: string): boolean {
	const openTagMatch = svgText.match(/<svg\b[^>]*>/i)
	if (!openTagMatch) return false
	const openTag = openTagMatch[0]
	const hasWidth = /\bwidth\s*=\s*["']\s*\d+(\.\d+)?(px)?\s*["']/i.test(openTag)
	const hasHeight = /\bheight\s*=\s*["']\s*\d+(\.\d+)?(px)?\s*["']/i.test(openTag)
	return hasWidth && hasHeight
}

/**
 * 在 Node 环境下将内联或远程 SVG 光栅化为 PNG 预览图（写入 `rel.data`）
 */
async function createNodeSvgPngPreview(rel: ISlideRelMedia, encodeCtx: MediaEncodeContext): Promise<string> {
	const rawData = typeof rel.data === 'string' ? rel.data : ''
	if (!rawData) {
		return usePlaceholderImage(rel, [], `createNodeSvgPngPreview: empty svg data (${rel.path})`)
	}

	const sizeW = Number(rel.svgSize?.w || 0)
	const sizeH = Number(rel.svgSize?.h || 0)
	const cacheKey = `${rawData}|${sizeW}|${sizeH}`

	let renderProm = encodeCtx.svgPngCache.get(cacheKey)
	if (!renderProm) {
		renderProm = (async (): Promise<string | null> => {
			const sharp = await loadNodeSharp()
			if (!sharp) return null

			const svgBuffer = decodeSvgDataToBuffer(rawData)
			if (!svgBuffer || svgBuffer.length === 0) return null

			try {
				const svgText = svgBuffer.toString('utf8')
				const density = SVG_PREVIEW_BASE_DENSITY * SVG_PREVIEW_RASTER_SCALE
				const pipeline = sharp(svgBuffer, { density })

				if (!hasExplicitSvgDimensions(svgText) && sizeW > 0 && sizeH > 0) {
					const targetW = Math.min(
						SVG_PREVIEW_MAX_PX,
						Math.max(SVG_PREVIEW_MIN_PX, Math.round((sizeW / EMU) * SVG_PREVIEW_DEFAULT_DPI * SVG_PREVIEW_RASTER_SCALE))
					)
					const targetH = Math.min(
						SVG_PREVIEW_MAX_PX,
						Math.max(SVG_PREVIEW_MIN_PX, Math.round((sizeH / EMU) * SVG_PREVIEW_DEFAULT_DPI * SVG_PREVIEW_RASTER_SCALE))
					)
					const pngBuf = await pipeline.resize(targetW, targetH, { fit: 'fill' }).png().toBuffer()
					return `data:image/png;base64,${pngBuf.toString('base64')}`
				}

				const pngBuf = await pipeline
					.resize({
						width: SVG_PREVIEW_MAX_PX,
						height: SVG_PREVIEW_MAX_PX,
						fit: 'inside',
						withoutEnlargement: true,
					})
					.png()
					.toBuffer()
				return `data:image/png;base64,${pngBuf.toString('base64')}`
			} catch (ex) {
				console.warn(`WARN: Node SVG PNG preview failed for ${rel.path}: ${String(ex)}`)
				return null
			}
		})()
		encodeCtx.svgPngCache.set(cacheKey, renderProm)
	}

	const pngDataUri = await renderProm
	if (!pngDataUri) {
		return usePlaceholderImage(rel, [], `createNodeSvgPngPreview: ${rel.path}`)
	}

	rel.data = pngDataUri
	rel.type = 'image/png'
	rel.extn = 'png'
	return 'done'
}

/**
 * 判断媒体关系是否为非图片类型（音频/视频），加载失败时不可替换为 PNG 占位图
 */
function isNonImageMediaRel (rel: ISlideRelMedia): boolean {
	const type = (rel?.type || '').toLowerCase()
	return type.startsWith('audio/') || type.startsWith('video/')
}

/**
 * Encode Image/Audio/Video into base64
 * @param {PresSlide | SlideLayout} layout - slide layout
 * @param {MediaEncodeContext} [context] - optional cross-slide media cache context
 * @return {Promise} promise
 */
export function encodeSlideMediaRels(layout: PresSlide | SlideLayout, context?: MediaEncodeContext): Array<Promise<string>> {
	const encodeCtx = context || createMediaEncodeContext()
	// STEP 1: Detect real Node runtime once
	const isNode = typeof process !== 'undefined' && !!process.versions?.node && process.release?.name === 'node'
	// These will be filled only when we’re in Node
	let fs: typeof import('fs') | undefined
	let http: typeof import('http') | undefined
	let https: typeof import('https') | undefined

	// STEP 2: Lazy-load Node built-ins if needed
	const loadNodeDeps = isNode
		? async () => {
			; ({ default: fs } = await import('fs'))
			; ({ default: http } = await import('http'))
			; ({ default: https } = await import('https'))
		}
		: async () => { }
	// Immediately start it when we know we’re in Node
	if (isNode) loadNodeDeps()

	// STEP 3: Prepare promises list
	const imageProms: Array<Promise<string>> = []

	// A: Capture all audio/image/video candidates for encoding (filtering online/pre-encoded)
	const candidateRels = layout._relsMedia.filter(
		rel => rel.type !== 'online' && !rel.data && (!rel.path || (rel.path && !rel.path.includes('preencoded')))
	)

	// B: PERF: Mark dupes (same `path`) to avoid loading the same media over-and-over!
	const unqPaths: string[] = []
	candidateRels.forEach(rel => {
		if (!unqPaths.includes(rel.path)) {
			rel.isDuplicate = false
			unqPaths.push(rel.path)
		} else {
			rel.isDuplicate = true
		}
	})

	// STEP 4: Read/Encode each unique media item
	candidateRels
		.filter(rel => !rel.isDuplicate)
		.forEach(rel => {
			imageProms.push(
				(async () => {
					if (!https) await loadNodeDeps()

					// ────────────  NODE LOCAL FILE  ────────────
					if (isNode && fs && rel.path.indexOf('http') !== 0) {
						try {
							const bitmap = fs.readFileSync(rel.path)
							rel.data = Buffer.from(bitmap).toString('base64')
							candidateRels
								.filter(dupe => dupe.isDuplicate && dupe.path === rel.path)
								.forEach(dupe => (dupe.data = rel.data))
							if (rel.isSvgPng) {
								return await createNodeSvgPngPreview(rel, encodeCtx)
							}
							return 'done'
						} catch (ex) {
							return usePlaceholderImage(rel, candidateRels, String(ex))
						}
					}

					// ────────────  NODE HTTP(S)  ────────────
					if (isNode && https && http && rel.path.startsWith('http')) {
						let fetchProm = encodeCtx.urlCache.get(rel.path)
						if (!fetchProm) {
							fetchProm = new Promise<MediaFetchResult>((resolve) => {
								// Guard against double-settle: both the request-level and response-level
								// `error` events can fire for the same failure.
								let settled = false
								const settleFail = (reason: string): void => {
									if (settled) return
									settled = true
									resolve({ ok: false, reason })
								}
								const fetchUrl = (targetUrl: string, redirectDepth: number): void => {
									try {
										const client = targetUrl.startsWith('https://') ? https : http
										const req = client.get(targetUrl, res => {
											if (
												res.statusCode &&
												res.statusCode >= HTTP_STATUS_REDIRECT_MIN &&
												res.statusCode < HTTP_STATUS_REDIRECT_MAX &&
												res.headers.location &&
												redirectDepth < MAX_HTTP_REDIRECTS
											) {
												res.resume()
												const nextUrl = new URL(res.headers.location, targetUrl).toString()
												fetchUrl(nextUrl, redirectDepth + 1)
												return
											}
											if (res.statusCode && res.statusCode >= HTTP_STATUS_ERROR_MIN) {
												res.resume()
												settleFail(`http(s).get: ${targetUrl} (${res.statusCode})`)
												return
											}
											const chunks: Buffer[] = []
											res.on('data', (chunk: Buffer | string) => {
												chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'binary'))
											})
											res.on('end', () => {
												if (settled) return
												settled = true
												resolve({ ok: true, base64: Buffer.concat(chunks).toString('base64') })
											})
											res.on('error', () => settleFail(`http(s).get: ${targetUrl}`))
										})
										req.on('error', () => settleFail(`http(s).get: ${targetUrl}`))
										req.setTimeout(HTTP_REQUEST_TIMEOUT_MS, () => {
											req.destroy()
											settleFail(`http(s).get timeout: ${targetUrl}`)
										})
									} catch (ex) {
										settleFail(`http(s).get: ${targetUrl} (${String(ex)})`)
									}
								}
								fetchUrl(rel.path, 0)
							})
							encodeCtx.urlCache.set(rel.path, fetchProm)
						}

						const fetchResult = await fetchProm
						if (fetchResult.ok === false) {
							return usePlaceholderImage(rel, candidateRels, fetchResult.reason)
						}

						const mimeType = rel.isSvgPng ? 'image/svg+xml' : rel.type || 'application/octet-stream'
						rel.data = `data:${mimeType};base64,${fetchResult.base64}`
						candidateRels
							.filter(dupe => dupe.isDuplicate && dupe.path === rel.path)
							.forEach(dupe => (dupe.data = rel.data))

						if (rel.isSvgPng) {
							return await createNodeSvgPngPreview(rel, encodeCtx)
						}
						return 'done'
					}

					// ────────────  BROWSER  ────────────
					return await new Promise<string>((resolve, reject) => {
						// A: build request
						const xhr = new XMLHttpRequest()
						xhr.onload = () => {
							if (xhr.status >= HTTP_STATUS_ERROR_MIN) {
								resolve(usePlaceholderImage(rel, candidateRels, `xhr.onload: ${rel.path} (${xhr.status})`))
								return
							}
							const reader = new FileReader()
							reader.onloadend = () => {
								rel.data = reader.result as string
								candidateRels
									.filter(dupe => dupe.isDuplicate && dupe.path === rel.path)
									.forEach(dupe => (dupe.data = rel.data))
								if (!rel.isSvgPng) {
									resolve('done')
								} else {
									createSvgPngPreview(rel)
										.then(() => resolve('done'))
										.catch(reject)
								}
							}
							reader.readAsDataURL(xhr.response)
						}
						xhr.onerror = () => {
							resolve(usePlaceholderImage(rel, candidateRels, `xhr.onerror: ${rel.path}`))
						}
						// B: execute request
						xhr.open('GET', rel.path)
						xhr.responseType = 'blob'
						xhr.send()
					})
				})(),
			)
		})

	// STEP 5: SVG-PNG previews
	// ......: "SVG:" base64 data still requires a png to be generated
	// ......: (`isSvgPng` flag this as the preview image, not the SVG itself)
	// NOTE: 必须同步 push Promise，否则 encodeSlideMediaRels 返回后 Promise.all 不会等待异步转换完成
	layout._relsMedia
		.filter(rel => rel.isSvgPng && rel.data)
		.forEach(rel => {
			if (isNode) {
				imageProms.push(createNodeSvgPngPreview(rel, encodeCtx))
			} else {
				imageProms.push(createSvgPngPreview(rel))
			}
		})

	return imageProms
}

/**
 * Create SVG preview image
 * @param {ISlideRelMedia} rel - slide rel
 * @return {Promise} promise
 */
async function createSvgPngPreview(rel: ISlideRelMedia): Promise<string> {
	return await new Promise((resolve) => {
		// A: Create
		const image = new Image()

		// B: Set onload event
		image.onload = () => {
			// First: Check for any errors: This is the best method (try/catch wont work, etc.)
			if (image.width + image.height === 0) {
				image.onerror('h/w=0')
			}
			let canvas: HTMLCanvasElement = document.createElement('CANVAS') as HTMLCanvasElement
			const ctx = canvas.getContext('2d')
			canvas.width = image.width
			canvas.height = image.height
			ctx.drawImage(image, 0, 0)
			// Users running on local machine will get the following error:
			// "SecurityError: Failed to execute 'toDataURL' on 'HTMLCanvasElement': Tainted canvases may not be exported."
			// when the canvas.toDataURL call executes below.
			try {
				rel.data = canvas.toDataURL(rel.type)
				resolve('done')
			} catch (ex) {
				image.onerror(ex.toString())
			}
			canvas = null
		}
		image.onerror = () => {
			resolve(usePlaceholderImage(rel, [], `createSvgPngPreview: ${rel.path}`))
		}

		// C: Load image
		image.src = typeof rel.data === 'string' ? rel.data : IMG_BROKEN
	})
}

function usePlaceholderImage(
	rel: ISlideRelMedia,
	candidateRels: ISlideRelMedia[],
	reason: string
): string {
	if (isNonImageMediaRel(rel)) {
		console.warn(`WARN: Unable to load media, skipping asset: ${rel.path}${reason ? ` (${reason})` : ''}`)
		const originalPath = rel.path
		;[rel, ...candidateRels.filter(dupe => dupe.isDuplicate && dupe.path === originalPath)].forEach(item => {
			item._loadFailed = true
			item.data = ''
		})
		return 'done'
	}
	console.warn(`WARN: Unable to load image, using placeholder: ${rel.path}${reason ? ` (${reason})` : ''}`)
	setPlaceholderImage(rel, candidateRels, IMG_LOAD_FAIL_PLACEHOLDER)
	return 'done'
}

function setPlaceholderImage(rel: ISlideRelMedia, candidateRels: ISlideRelMedia[], data: string): void {
	const originalPath = rel.path
	const target = rel.Target.replace(/\.[^./]+$/, '.png')
	;[rel, ...candidateRels.filter(dupe => dupe.isDuplicate && dupe.path === originalPath)].forEach(item => {
		item.type = 'image/png'
		item.extn = 'png'
		item.data = data
		item.Target = target
	})
}

/**
 * FIXME: TODO: currently unused
 * TODO: Should return a Promise
 */
/*
function getSizeFromImage (inImgUrl: string): { width: number, height: number } {
	const sizeOf = typeof require !== 'undefined' ? require('sizeof') : null // NodeJS

	if (sizeOf) {
		try {
			const dimensions = sizeOf(inImgUrl)
			return { width: dimensions.width, height: dimensions.height }
		} catch (ex) {
			console.error('ERROR: sizeOf: Unable to load image: ' + inImgUrl)
			return { width: 0, height: 0 }
		}
	} else if (Image && typeof Image === 'function') {
		// A: Create
		const image = new Image()

		// B: Set onload event
		image.onload = () => {
			// FIRST: Check for any errors: This is the best method (try/catch wont work, etc.)
			if (image.width + image.height === 0) {
				return { width: 0, height: 0 }
			}
			const obj = { width: image.width, height: image.height }
			return obj
		}
		image.onerror = () => {
			console.error(`ERROR: image.onload: Unable to load image: ${inImgUrl}`)
		}

		// C: Load image
		image.src = inImgUrl
	}
}
*/
