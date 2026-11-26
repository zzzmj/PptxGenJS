const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const JSZip = require('jszip')
const PptxGenJS = require('../dist/pptxgen.cjs.js')

// 1x1 蓝色 PNG 测试图（避免网络依赖）
const SAMPLE_PNG_DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const ALL_ENTRANCE_CASES = [
	{ key: 'fade-in', label: '淡入 fade-in', presetID: 10, presetSubtype: 0 },
	{ key: 'top-in', label: '顶飞 top-in', presetID: 2, presetSubtype: 1 },
	{ key: 'bottom-in', label: '底飞 bottom-in', presetID: 2, presetSubtype: 4 },
	{ key: 'left-in', label: '左飞 left-in', presetID: 2, presetSubtype: 8 },
	{ key: 'right-in', label: '右飞 right-in', presetID: 2, presetSubtype: 2 },
	{ key: 'animate__rotateZoomIn', label: '旋缩 rotateZoomIn', presetID: 31, presetSubtype: 0 },
	{ key: 'animate__zoomIn', label: '缩放 zoomIn', presetID: 23, presetSubtype: 16 },
	{ key: 'animate__stretchXIn', label: '横伸 stretchXIn', presetID: 17, presetSubtype: 10 },
	{ key: 'animate__wipeInDown', label: '下擦 wipeInDown', presetID: 22, presetSubtype: 1 },
	{ key: 'wipe', label: '左擦 wipe', presetID: 22, presetSubtype: 8 },
	{ key: 'split', label: '劈裂 split', presetID: 16, presetSubtype: 21 },
	{ key: 'wheel', label: '轮子 wheel', presetID: 21, presetSubtype: 1 },
	{ key: 'bounce', label: '弹跳 bounce', presetID: 26, presetSubtype: 0 },
]

/**
 * 断言单页 XML 中所有 <p:cNvPr id="..."/> 全局唯一
 */
function assertUniqueSpIds (slideXml, slideName) {
	const matches = Array.from(slideXml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)).map(m => Number(m[1]))
	assert(matches.length > 0, `${slideName}: 缺少 cNvPr 节点`)
	const unique = new Set(matches)
	assert.equal(unique.size, matches.length, `${slideName}: 存在重复的 spId: ${matches.join(', ')}`)
	return unique
}

/**
 * 断言 <p:timing> 中所有 <p:spTgt spid="..."/> 均命中真实存在的形状或编组 spId
 */
function assertTimingTargetsExist (slideXml, validSpIds, slideName) {
	const targets = Array.from(slideXml.matchAll(/<p:spTgt\b[^>]*\bspid="(\d+)"/g)).map(m => Number(m[1]))
	for (const spid of targets) {
		assert(validSpIds.has(spid), `${slideName}: 动画引用了不存在的 spid=${spid}`)
	}
	return targets
}

/**
 * 断言 <p:sld> 顶层节点严格符合 OOXML 顺序：cSld -> clrMapOvr -> transition -> timing
 */
function assertSlideElementOrder (slideXml, slideName) {
	const idxCSld = slideXml.indexOf('</p:cSld>')
	const idxClr = slideXml.indexOf('<p:clrMapOvr>')
	const idxTrans = slideXml.indexOf('<p:transition')
	const idxTiming = slideXml.indexOf('<p:timing>')
	assert(idxCSld > 0 && idxClr > idxCSld, `${slideName}: clrMapOvr 顺序错误`)
	if (idxTrans > 0) {
		assert(idxTrans > idxClr, `${slideName}: transition 必须在 clrMapOvr 之后`)
	}
	if (idxTiming > 0) {
		assert(idxTiming > idxClr, `${slideName}: timing 必须在 clrMapOvr 之后`)
		if (idxTrans > 0) {
			assert(idxTiming > idxTrans, `${slideName}: timing 必须在 transition 之后`)
		}
	}
}

async function main () {
	const pptx = new PptxGenJS()
	pptx.defineLayout({ name: 'WEB_800x450', width: 800 / 60, height: 450 / 60 })
	pptx.layout = 'WEB_800x450'

	// ===================== 第 1 页：全部 13 项进入动画总览 =====================
	const slide1 = pptx.addSlide()
	slide1.background = { color: 'F7F9FC' }
	slide1.transition = { type: 'fade-in-fade-out' }
	slide1.addText('第一阶段验证：全部 12 类进入动画（进页自动连续播放）', {
		x: 0.5, y: 0.3, w: 12.3, h: 0.6,
		fontSize: 22, bold: true, color: '1F2937', fontFace: 'Microsoft YaHei',
	})

	ALL_ENTRANCE_CASES.forEach((item, idx) => {
		const col = idx % 5
		const row = Math.floor(idx / 5)
		const x = 0.5 + col * 2.5
		const y = 1.2 + row * 1.9
		slide1.addText(`${idx + 1}. ${item.label}`, {
			x, y, w: 2.25, h: 1.45,
			fill: { color: idx % 2 === 0 ? '2563EB' : '0F766E' },
			color: 'FFFFFF',
			fontSize: 13,
			bold: true,
			align: 'center',
			valign: 'middle',
			fontFace: 'Microsoft YaHei',
			animation: {
				type: item.key,
				durationTime: 650,
				delayTime: 0,
				sort: idx + 1,
				triggerType: 'AFTER_PREVIOUS',
			},
		})
	})

	// ===================== 第 2 页：智能裂变编组 + Z-order 穿插 + 旋转翻转 =====================
	const slide2 = pptx.addSlide()
	slide2.background = { color: 'FFFFFF' }
	slide2.transition = { type: 'right-in-left-out' }
	slide2.addText('第 2 页：智能裂变编组 & Z-order 穿插 & 旋转翻转验证', {
		x: 0.5, y: 0.3, w: 12.3, h: 0.6,
		fontSize: 22, bold: true, color: '111827', fontFace: 'Microsoft YaHei',
	})

	// 组 A：连续 3 个元素（矩形底 + 图片 + 文字），应合并为 1 个 <p:grpSp>
	slide2.addShape(pptx.ShapeType.roundRect, {
		x: 0.6, y: 1.3, w: 3.6, h: 4.8,
		fill: { color: 'DBEAFE' }, line: { color: '3B82F6', width: 1.5 },
		groupId: 'group-A',
		animation: { type: 'left-in', durationTime: 700, sort: 1, triggerType: 'AFTER_PREVIOUS' },
	})
	slide2.addImage({
		data: SAMPLE_PNG_DATA, x: 1.0, y: 1.7, w: 2.8, h: 1.6,
		groupId: 'group-A',
		animation: { type: 'left-in', durationTime: 700, sort: 2, triggerType: 'WITH_PREVIOUS' },
	})
	slide2.addText('组 A（连续 3 元素）\n合并为单一原生编组', {
		x: 0.9, y: 3.6, w: 3.0, h: 2.0,
		fontSize: 16, bold: true, color: '1E3A8A', align: 'center', valign: 'middle',
		fontFace: 'Microsoft YaHei',
		groupId: 'group-A',
		animation: { type: 'left-in', durationTime: 700, sort: 3, triggerType: 'WITH_PREVIOUS' },
	})

	// 组 B（被未编组金色横幅从中间穿插）：
	// 下层 2 个元素（连续 -> 子组 B1）
	slide2.addShape(pptx.ShapeType.rect, {
		x: 4.8, y: 1.3, w: 3.6, h: 4.8,
		fill: { color: 'FEE2E2' }, line: { color: 'EF4444', width: 1.5 },
		groupId: 'group-B',
		animation: { type: 'animate__rotateZoomIn', durationTime: 750, sort: 4, triggerType: 'AFTER_PREVIOUS' },
	})
	slide2.addText('组 B 下层（应在金色横幅之下）', {
		x: 5.0, y: 1.6, w: 3.2, h: 1.0,
		fontSize: 14, bold: true, color: '991B1B', align: 'center', fontFace: 'Microsoft YaHei',
		groupId: 'group-B',
		animation: { type: 'animate__rotateZoomIn', durationTime: 750, sort: 5, triggerType: 'WITH_PREVIOUS' },
	})
	// 未编组穿插横幅（夹在组 B 下层与上层之间！）
	slide2.addShape(pptx.ShapeType.rect, {
		x: 4.5, y: 3.2, w: 4.2, h: 1.1,
		fill: { color: 'F59E0B', transparency: 15 },
	})
	// 组 B 上层 2 个元素（连续 -> 子组 B2，裂变后强制 WITH_PREVIOUS 与 B1 同步入场，且保持在横幅之上！）
	slide2.addShape(pptx.ShapeType.ellipse, {
		x: 5.9, y: 3.1, w: 1.4, h: 1.4,
		fill: { color: 'DC2626' },
		groupId: 'group-B',
		animation: { type: 'animate__rotateZoomIn', durationTime: 750, sort: 6, triggerType: 'WITH_PREVIOUS' },
	})
	slide2.addText('组 B 上层\n（压在横幅之上）', {
		x: 5.0, y: 4.7, w: 3.2, h: 1.1,
		fontSize: 14, bold: true, color: '7F1D1D', align: 'center', fontFace: 'Microsoft YaHei',
		groupId: 'group-B',
		animation: { type: 'animate__rotateZoomIn', durationTime: 750, sort: 7, triggerType: 'WITH_PREVIOUS' },
	})

	// 组 C：包含旋转 25° + 水平翻转，验证坐标/旋转不偏移
	slide2.addShape(pptx.ShapeType.rightArrow, {
		x: 9.2, y: 1.8, w: 2.8, h: 1.2,
		fill: { color: '10B981' }, rotate: 25, flipH: true,
		groupId: 'group-C',
		animation: { type: 'animate__zoomIn', durationTime: 700, sort: 8, triggerType: 'AFTER_PREVIOUS' },
	})
	slide2.addText('组 C：旋转 25° + 翻转', {
		x: 9.1, y: 3.8, w: 3.3, h: 1.2,
		fill: { color: 'D1FAE5' }, color: '065F46', fontSize: 15, bold: true, align: 'center', valign: 'middle',
		fontFace: 'Microsoft YaHei',
		groupId: 'group-C',
		animation: { type: 'animate__zoomIn', durationTime: 700, sort: 9, triggerType: 'WITH_PREVIOUS' },
	})

	// ===================== 第 3 页：触发方式与延迟组合测试 =====================
	const slide3 = pptx.addSlide()
	slide3.background = { color: '111827' }
	slide3.transition = { type: { enter: 'animate__zoomIn', leave: 'animate__zoomInLeave' } }
	slide3.addText('第 3 页：触发方式（自动 / 并行 / 延迟 / 点击）验证', {
		x: 0.5, y: 0.3, w: 12.3, h: 0.6,
		fontSize: 22, bold: true, color: 'F9FAFB', fontFace: 'Microsoft YaHei',
	})
	slide3.addText('Step 1: 进页自动播放 (AFTER_PREVIOUS)', {
		x: 0.8, y: 1.4, w: 5.5, h: 1.0, fill: { color: '3B82F6' }, color: 'FFFFFF', fontSize: 15, align: 'center', valign: 'middle',
		animation: { type: 'left-in', durationTime: 600, sort: 1, triggerType: 'AFTER_PREVIOUS' },
	})
	slide3.addText('Step 1b: 同时播放 + 延迟 300ms (WITH_PREVIOUS)', {
		x: 6.8, y: 1.4, w: 5.5, h: 1.0, fill: { color: '8B5CF6' }, color: 'FFFFFF', fontSize: 15, align: 'center', valign: 'middle',
		animation: { type: 'right-in', durationTime: 600, delayTime: 300, sort: 2, triggerType: 'WITH_PREVIOUS' },
	})
	slide3.addText('Step 2: 鼠标点击触发 (ON_CLICK)', {
		x: 0.8, y: 3.2, w: 11.5, h: 1.2, fill: { color: 'F59E0B' }, color: '111827', fontSize: 18, bold: true, align: 'center', valign: 'middle',
		animation: { type: 'bounce', durationTime: 850, sort: 3, triggerType: 'ON_CLICK' },
	})
	slide3.addText('Step 3: 点击后接续自动播 (AFTER_PREVIOUS)', {
		x: 0.8, y: 5.0, w: 11.5, h: 1.2, fill: { color: '10B981' }, color: 'FFFFFF', fontSize: 18, bold: true, align: 'center', valign: 'middle',
		animation: { type: 'animate__stretchXIn', durationTime: 700, sort: 4, triggerType: 'AFTER_PREVIOUS' },
	})

	// ===================== 第 4 页：applyAnimationInfo 协议 + 备注 + 表格 =====================
	const slide4 = pptx.addSlide()
	slide4.background = { color: 'FFFBEB' }
	slide4.addText('第 4 页：直接兼容现有 animationInfo[slideIndex] 协议', {
		x: 0.5, y: 0.3, w: 12.3, h: 0.6,
		fontSize: 22, bold: true, color: '78350F', fontFace: 'Microsoft YaHei',
	})
	// index 1 & 2 组成 card-1
	slide4.addShape(pptx.ShapeType.roundRect, { x: 0.6, y: 1.3, w: 5.6, h: 2.3, fill: { color: 'FEF3C7' }, line: { color: 'D97706', width: 1.5 } })
	slide4.addText('卡片 1（通过 applyAnimationInfo 编组 + 擦除入场）', { x: 0.9, y: 1.7, w: 5.0, h: 1.5, fontSize: 16, color: '92400E', align: 'center', valign: 'middle' })
	// index 3 为原生表格（不编组，独立支持动画）
	slide4.addTable([
		[{ text: '维度', options: { bold: true, fill: { color: 'F59E0B' }, color: 'FFFFFF' } }, { text: '纯前端直出', options: { bold: true, fill: { color: 'F59E0B' }, color: 'FFFFFF' } }],
		['文件体积', '更小（图片去重 + 零二次重存）'],
		['编组与动画', '原生 OOXML 零损耗'],
	], { x: 0.6, y: 4.0, w: 12.0, rowH: 0.65, fontSize: 14, border: { pt: 1, color: 'FCD34D' } })
	// index 4 & 5 组成 card-2
	slide4.addShape(pptx.ShapeType.roundRect, { x: 6.8, y: 1.3, w: 5.8, h: 2.3, fill: { color: 'E0E7FF' }, line: { color: '4F46E5', width: 1.5 } })
	slide4.addText('卡片 2（applyAnimationInfo + 切页 Cover）', { x: 7.1, y: 1.7, w: 5.2, h: 1.5, fontSize: 16, color: '3730A3', align: 'center', valign: 'middle' })
	// 追加备注，验证不影响 shapeIndex 对齐
	slide4.addNotes('这是第 4 页演讲者备注，验证备注节点不会错位影响动画下标。')
	slide4.applyAnimationInfo({
		page: { type: { mode: 'overlay', enter: 'animate__slideInRight', leave: 'animate__slideOutLeft' } },
		1: { durationTime: 700, delayTime: 0, sort: 2, triggerType: 'WITH_PREVIOUS', type: 'animate__wipeInDown', groupId: 'proto-card-1' },
		2: { durationTime: 700, delayTime: 0, sort: 1, triggerType: 'AFTER_PREVIOUS', type: 'animate__wipeInDown', groupId: 'proto-card-1' },
		3: { durationTime: 650, delayTime: 0, sort: 3, triggerType: 'AFTER_PREVIOUS', type: 'fade-in', groupId: null },
		4: { durationTime: 700, delayTime: 0, sort: 4, triggerType: 'AFTER_PREVIOUS', type: 'bottom-in', groupId: 'proto-card-2' },
		5: { durationTime: 700, delayTime: 0, sort: 5, triggerType: 'WITH_PREVIOUS', type: 'bottom-in', groupId: 'proto-card-2' },
	})

	// ===================== 第 5 页：Split 切页转场 + Wipe 切页测试 =====================
	const slide5 = pptx.addSlide()
	slide5.background = { color: 'ECFDF5' }
	slide5.transition = { type: { enter: 'animate__pageSplitIn', leave: 'animate__pageSplitOut', mode: 'overlay' } }
	slide5.addText('第 5 页：Split 切页转场 + 完整验收收尾', {
		x: 1.0, y: 2.5, w: 11.3, h: 2.0,
		fontSize: 32, bold: true, color: '065F46', align: 'center', valign: 'middle',
		fontFace: 'Microsoft YaHei',
		animation: { type: 'animate__zoomIn', durationTime: 800, sort: 1, triggerType: 'AFTER_PREVIOUS' },
	})

	// 生成并落盘实测文件
	const buffer = await pptx.write({ outputType: 'nodebuffer', compression: true })
	const outDir = path.resolve(__dirname, '../outputs')
	fs.mkdirSync(outDir, { recursive: true })
	const outPath = path.join(outDir, 'phase1-group-animation-demo.pptx')
	fs.writeFileSync(outPath, buffer)

	// ===================== 严格 XML 自动化断言 =====================
	const zip = await JSZip.loadAsync(buffer)

	// 1. 校验 [Content_Types].xml 无多余 slideMaster2+
	const contentTypesXml = await zip.file('[Content_Types].xml').async('string')
	const masterOverrides = contentTypesXml.match(/slideMaster\d+\.xml/g) || []
	assert.deepEqual(masterOverrides, ['slideMaster1.xml'], `存在多余的 slideMaster Override: ${masterOverrides.join(', ')}`)

	// 2. 校验每页 spId 唯一、timing 目标全部有效、OOXML 顺序合法
	const slideXmls = []
	for (let i = 1; i <= 5; i++) {
		const xml = await zip.file(`ppt/slides/slide${i}.xml`).async('string')
		slideXmls.push(xml)
		const validIds = assertUniqueSpIds(xml, `slide${i}`)
		assertTimingTargetsExist(xml, validIds, `slide${i}`)
		assertSlideElementOrder(xml, `slide${i}`)
	}

	// 3. 第 1 页：全部 13 项进入动画 presetID & presetSubtype 精确核对 + Fade 转场
	const s1 = slideXmls[0]
	assert(s1.includes('<p:transition spd="med"><p:fade/></p:transition>'), 'slide1 缺少 fade 转场')
	for (const c of ALL_ENTRANCE_CASES) {
		const pattern = `presetID="${c.presetID}" presetClass="entr" presetSubtype="${c.presetSubtype}"`
		assert(s1.includes(pattern), `slide1 缺少动画 ${c.key}: ${pattern}`)
	}

	// 4. 第 2 页：智能裂变编组检查（组 A=1组, 组 B 裂变为 2 子组, 组 C=1组 -> 共 4 个 <p:grpSp>）
	const s2 = slideXmls[1]
	const grpMatches = s2.match(/<p:grpSp>/g) || []
	assert.equal(grpMatches.length, 4, `slide2 期望 4 个 <p:grpSp>，实际 ${grpMatches.length}`)
	// 验证组 B 裂变出的第 2 个子组强制为 withEffect
	const rotateZoomEffects = Array.from(s2.matchAll(/presetID="31"[^>]*nodeType="([^"]+)"/g)).map(m => m[1])
	assert.deepEqual(rotateZoomEffects, ['afterEffect', 'withEffect'], `组 B 裂变子组触发类型错误: ${rotateZoomEffects.join(', ')}`)
	// 验证未编组穿插横幅位于组 B 第 1 子组与第 2 子组之间（保 Z-order）
	const grpB1Idx = s2.indexOf('组 B 下层')
	const bannerIdx = s2.indexOf('F59E0B')
	const grpB2Idx = s2.indexOf('组 B 上层')
	assert(grpB1Idx > 0 && bannerIdx > grpB1Idx && grpB2Idx > bannerIdx, '组 B 穿插 Z-order 遭到破坏')
	// 验证组 C 旋转与翻转完整保留
	assert(s2.includes('flipH="1"') && s2.includes('rot="1500000"'), '组 C 旋转或水平翻转丢失')

	// 5. 第 3 页：验证自动播放 + 点击分拆为 2 个 clickPar + 延迟 300ms
	const s3 = slideXmls[2]
	assert(s3.includes('<p:transition spd="med"><p:zoom dir="in"/></p:transition>'), 'slide3 缺少 zoom 转场')
	const clickPars = s3.match(/nodeType="clickPar"/g) || []
	assert.equal(clickPars.length, 2, `slide3 期望 2 个 clickPar（自动组 + 点击组），实际 ${clickPars.length}`)
	assert(s3.includes('<p:cond delay="300"/>'), 'slide3 缺少 300ms 延迟')

	// 6. 第 4 页：验证 applyAnimationInfo 协议、2 个卡片编组、表格独立动画、notes 不干扰、Cover 转场
	const s4 = slideXmls[3]
	assert(s4.includes('<p:transition spd="med"><p:cover dir="l"/></p:transition>'), 'slide4 缺少 cover 转场')
	assert.equal((s4.match(/<p:grpSp>/g) || []).length, 2, 'slide4 期望 2 个卡片编组')
	assert.equal((s4.match(/<p:bldP\b/g) || []).length, 3, 'slide4 期望 3 条动画（2 个卡片编组 + 1 个表格）')

	// 7. 第 5 页：Split 转场
	assert(slideXmls[4].includes('<p:transition spd="med"><p:split orient="vert" dir="out"/></p:transition>'), 'slide5 缺少 split 转场')

	console.log(`ALL PASSED! 生成实测文件: ${outPath} (${(buffer.length / 1024).toFixed(1)} KB)`)
}

main().catch(error => {
	console.error(error)
	process.exitCode = 1
})
