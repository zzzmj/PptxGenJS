/**
 * PptxGenJS: 智能裂变编组、元素进入动画与切页转场 XML 生成模块
 * 严格遵循 OOXML PresentationML (ECMA-376) 规范
 */

import { SLIDE_OBJECT_TYPES } from './core-enums'
import {
	ISlideObject,
	PresSlide,
	SlideAnimationInfoMap,
	SlideAnimationProps,
	SlideLayout,
	SlideTransitionProps,
} from './core-interfaces'
import { encodeXmlEntities } from './gen-utils'

/** 默认单次进入动画时长（毫秒） */
const DEFAULT_ANIMATION_DURATION_MS = 500
/** 默认进入动画延迟（毫秒） */
const DEFAULT_ANIMATION_DELAY_MS = 0
/** 背景音乐跨页播放默认覆盖页数（与 PowerPoint/Aspose 保持一致） */
const BGM_ACROSS_SLIDES_COUNT = 999
/** 背景音乐单页播放覆盖页数 */
const BGM_SINGLE_SLIDE_COUNT = 1
/** OOXML 音量满值（100% = 100000） */
const AUDIO_VOLUME_MAX = 100000
/** 背景音乐默认音量（80%） */
const DEFAULT_BGM_VOLUME_RATIO = 0.8
/** 编组最小宽高（EMU），避免 0 宽高导致 PowerPoint 除零异常 */
const MIN_GROUP_EXTENT_EMU = 1
/** 百分比时间轴满值（100% = 100000） */
const TIMELINE_FULL_PCT = 100000
/** 角度转弧度系数 */
const DEG_TO_RAD = Math.PI / 180
/** 旋转角度初始值（缩放并旋转默认 90 度） */
const GROW_AND_TURN_START_DEG = 90
/** Bounce 弹跳基准总时长（毫秒，用于按比例缩放各阶段） */
const BOUNCE_BASE_DURATION_MS = 750
/** Bounce 弹跳各阶段时间点与缩放比例配置 */
const BOUNCE_WIPE_RATIO = 218 / BOUNCE_BASE_DURATION_MS
const BOUNCE_MOVE_X_RATIO = 682 / BOUNCE_BASE_DURATION_MS
const BOUNCE_FALL_STAGES = [
	{ delayRatio: 0, durRatio: 248 / BOUNCE_BASE_DURATION_MS, divisor: 3, startVal: 0.5, tmFilter: '0.0,0.0; 0.25,0.07; 0.50,0.2; 0.75,0.467; 1.0,1.0' },
	{ delayRatio: 248 / BOUNCE_BASE_DURATION_MS, durRatio: 248 / BOUNCE_BASE_DURATION_MS, divisor: 9, startVal: 0, tmFilter: '0, 0; 0.125,0.2665; 0.25,0.4; 0.375,0.465; 0.5,0.5; 0.625,0.535; 0.75,0.6; 0.875,0.7335; 1,1' },
	{ delayRatio: 495 / BOUNCE_BASE_DURATION_MS, durRatio: 124 / BOUNCE_BASE_DURATION_MS, divisor: 27, startVal: 0, tmFilter: '0, 0; 0.125,0.2665; 0.25,0.4; 0.375,0.465; 0.5,0.5; 0.625,0.535; 0.75,0.6; 0.875,0.7335; 1,1' },
	{ delayRatio: 622 / BOUNCE_BASE_DURATION_MS, durRatio: 60 / BOUNCE_BASE_DURATION_MS, divisor: 81, startVal: 0, tmFilter: '0, 0; 0.125,0.2665; 0.25,0.4; 0.375,0.465; 0.5,0.5; 0.625,0.535; 0.75,0.6; 0.875,0.7335; 1,1' },
]
const BOUNCE_SQUASH_STAGES = [
	{ squashDelayRatio: 244 / BOUNCE_BASE_DURATION_MS, squashDurRatio: 10 / BOUNCE_BASE_DURATION_MS, squashY: 60000, recoverDelayRatio: 253 / BOUNCE_BASE_DURATION_MS, recoverDurRatio: 62 / BOUNCE_BASE_DURATION_MS },
	{ squashDelayRatio: 492 / BOUNCE_BASE_DURATION_MS, squashDurRatio: 10 / BOUNCE_BASE_DURATION_MS, squashY: 80000, recoverDelayRatio: 502 / BOUNCE_BASE_DURATION_MS, recoverDurRatio: 62 / BOUNCE_BASE_DURATION_MS },
	{ squashDelayRatio: 616 / BOUNCE_BASE_DURATION_MS, squashDurRatio: 10 / BOUNCE_BASE_DURATION_MS, squashY: 90000, recoverDelayRatio: 625 / BOUNCE_BASE_DURATION_MS, recoverDurRatio: 62 / BOUNCE_BASE_DURATION_MS },
	{ squashDelayRatio: 678 / BOUNCE_BASE_DURATION_MS, squashDurRatio: 10 / BOUNCE_BASE_DURATION_MS, squashY: 95000, recoverDelayRatio: 688 / BOUNCE_BASE_DURATION_MS, recoverDurRatio: 62 / BOUNCE_BASE_DURATION_MS },
]
const BOUNCE_SCALE_FULL = 100000
const BOUNCE_DECEL = 50000

/** 规范化后的触发类型 */
type NormalizedTrigger = 'ON_CLICK' | 'WITH_PREVIOUS' | 'AFTER_PREVIOUS'

/** 支持的进入动画种类 */
type EntranceBehaviorKind =
	| 'fade'
	| 'flyTop'
	| 'flyBottom'
	| 'flyLeft'
	| 'flyRight'
	| 'growAndTurn'
	| 'zoom'
	| 'stretchAcross'
	| 'wipeTop'
	| 'wipeLeft'
	| 'splitVerticalIn'
	| 'wheel1'
	| 'bounce'

interface EntrancePresetConfig {
	presetID: number
	presetSubtype: number
	kind: EntranceBehaviorKind
}

/** 12 种进入动画映射表（与后端 AnimationUtils / AnimationSupport 100% 对齐） */
const ENTRANCE_ANIMATION_MAP: Record<string, EntrancePresetConfig> = {
	'fade-in': { presetID: 10, presetSubtype: 0, kind: 'fade' },
	fade: { presetID: 10, presetSubtype: 0, kind: 'fade' },
	'top-in': { presetID: 2, presetSubtype: 1, kind: 'flyTop' },
	'bottom-in': { presetID: 2, presetSubtype: 4, kind: 'flyBottom' },
	'left-in': { presetID: 2, presetSubtype: 8, kind: 'flyLeft' },
	'right-in': { presetID: 2, presetSubtype: 2, kind: 'flyRight' },
	'fly-in': { presetID: 2, presetSubtype: 4, kind: 'flyBottom' },
	fly: { presetID: 2, presetSubtype: 4, kind: 'flyBottom' },
	animate__rotateZoomIn: { presetID: 31, presetSubtype: 0, kind: 'growAndTurn' },
	animate__zoomIn: { presetID: 23, presetSubtype: 16, kind: 'zoom' },
	'zoom-in': { presetID: 23, presetSubtype: 16, kind: 'zoom' },
	zoom: { presetID: 23, presetSubtype: 16, kind: 'zoom' },
	animate__stretchXIn: { presetID: 17, presetSubtype: 10, kind: 'stretchAcross' },
	animate__wipeInDown: { presetID: 22, presetSubtype: 1, kind: 'wipeTop' },
	wipe: { presetID: 22, presetSubtype: 8, kind: 'wipeLeft' },
	split: { presetID: 16, presetSubtype: 21, kind: 'splitVerticalIn' },
	wheel: { presetID: 21, presetSubtype: 1, kind: 'wheel1' },
	bounce: { presetID: 26, presetSubtype: 0, kind: 'bounce' },
}

const DEFAULT_ENTRANCE_CONFIG: EntrancePresetConfig = ENTRANCE_ANIMATION_MAP['fade-in']

/** 切页转场映射表（支持全部 group 与 css 转场类型） */
const SLIDE_TRANSITION_XML_MAP: Record<string, string> = {
	'fade-in-fade-out': '<p:fade/>',
	'bottom-in-top-out': '<p:push dir="u"/>',
	'top-in-bottom-out': '<p:push dir="d"/>',
	'right-in-left-out': '<p:push dir="l"/>',
	'left-in-right-out': '<p:push dir="r"/>',
	animate__zoomIn: '<p:zoom dir="in"/>',
	animate__slideInRight: '<p:cover dir="l"/>',
	animate__slideInLeft: '<p:cover dir="r"/>',
	animate__slideInDown: '<p:cover dir="d"/>',
	animate__slideInUp: '<p:cover dir="u"/>',
	animate__pageWipeInRight: '<p:wipe dir="r"/>',
	animate__pageWipeInLeft: '<p:wipe dir="l"/>',
	animate__pageWipeInDown: '<p:wipe dir="d"/>',
	animate__pageWipeInUp: '<p:wipe dir="u"/>',
	animate__pageSplitIn: '<p:split orient="vert" dir="out"/>',
}

/** 对象的 EMU 边界框信息 */
export interface SlideObjectBox {
	x: number
	y: number
	cx: number
	cy: number
	rotate?: number
}

/** 渲染树中的单个普通元素节点 */
export interface SingleRenderNode {
	kind: 'single'
	zRank: number
	slideObj: ISlideObject
	nodeKey: string
}

/** 渲染树中的编组节点（包含 2 个及以上连续同组子元素） */
export interface GroupRenderNode {
	kind: 'group'
	groupId: string
	groupName: string
	minRank: number
	box: { x: number, y: number, cx: number, cy: number }
	members: Array<{ zRank: number, slideObj: ISlideObject }>
	nodeKey: string
}

export type SlideRenderNode = SingleRenderNode | GroupRenderNode

/** 待绑定到具体 spId 的排序动画项 */
export interface ResolvedAnimationTask {
	nodeKey: string
	type: string
	triggerType: NormalizedTrigger
	durationMs: number
	delayMs: number
	sort: number
}

/** 已绑定真实 spId 的动画项 */
export interface BoundAnimationTask extends ResolvedAnimationTask {
	spId: number
}

export interface SlideGroupingAndAnimationPlan {
	renderNodes: SlideRenderNode[]
	animationTasks: ResolvedAnimationTask[]
	transition: SlideTransitionProps | null
}

/**
 * 判断对象是否允许参与编组（与后端 AutoShape / PictureFrame 规则保持一致）
 */
function isGroupableObject (slideObj: ISlideObject): boolean {
	if (!slideObj) return false
	if (slideObj.options?.placeholder) return false
	return slideObj._type === SLIDE_OBJECT_TYPES.text || slideObj._type === SLIDE_OBJECT_TYPES.image
}

/**
 * 判断对象是否允许绑定动画（允许形状、文本框、图片、表格、图表，排除备注和占位符）
 */
function isAnimatableObject (slideObj: ISlideObject): boolean {
	if (!slideObj) return false
	if (slideObj._type === SLIDE_OBJECT_TYPES.notes || slideObj._type === SLIDE_OBJECT_TYPES.placeholder) return false
	if (slideObj.options?.placeholder) return false
	return true
}

/**
 * 兼容 delay / delayTime 字段，统一输出非负毫秒值
 */
function resolveDelayMs (anim: SlideAnimationProps): number {
	if (!anim) return DEFAULT_ANIMATION_DELAY_MS
	if (typeof anim.delay === 'number' && Number.isFinite(anim.delay) && anim.delay > 0) {
		return Math.round(anim.delay)
	}
	if (typeof anim.delayTime === 'number' && Number.isFinite(anim.delayTime) && anim.delayTime > 0) {
		return Math.round(anim.delayTime)
	}
	return DEFAULT_ANIMATION_DELAY_MS
}

/**
 * 规范化动画持续时间（毫秒）
 */
function resolveDurationMs (anim: SlideAnimationProps): number {
	if (anim && typeof anim.durationTime === 'number' && Number.isFinite(anim.durationTime) && anim.durationTime > 0) {
		return Math.round(anim.durationTime)
	}
	return DEFAULT_ANIMATION_DURATION_MS
}

/**
 * 规范化触发类型字符串
 */
function normalizeTriggerType (raw?: string): NormalizedTrigger | null {
	if (!raw || typeof raw !== 'string') return null
	const upper = raw.trim().toUpperCase()
	if (upper === 'ON_CLICK' || upper === 'ON_PAGE_CLICK') return 'ON_CLICK'
	if (upper === 'WITH_PREVIOUS') return 'WITH_PREVIOUS'
	if (upper === 'AFTER_PREVIOUS') return 'AFTER_PREVIOUS'
	return null
}

/**
 * 计算单个元素（包含旋转）的外接轴对齐包围盒（EMU）
 */
function getRotatedAabb (box: SlideObjectBox): { minX: number, minY: number, maxX: number, maxY: number } {
	const x1 = box.x
	const y1 = box.y
	const x2 = box.x + box.cx
	const y2 = box.y + box.cy
	const rotate = typeof box.rotate === 'number' && Number.isFinite(box.rotate) ? box.rotate : 0
	if (!rotate || rotate % 360 === 0) {
		return { minX: Math.min(x1, x2), minY: Math.min(y1, y2), maxX: Math.max(x1, x2), maxY: Math.max(y1, y2) }
	}
	const cx = (x1 + x2) / 2
	const cy = (y1 + y2) / 2
	const rad = rotate * DEG_TO_RAD
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const corners = [
		[x1 - cx, y1 - cy],
		[x2 - cx, y1 - cy],
		[x2 - cx, y2 - cy],
		[x1 - cx, y2 - cy],
	]
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const [dx, dy] of corners) {
		const rx = cx + dx * cos - dy * sin
		const ry = cy + dx * sin + dy * cos
		if (rx < minX) minX = rx
		if (ry < minY) minY = ry
		if (rx > maxX) maxX = rx
		if (ry > maxY) maxY = ry
	}
	return { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY) }
}

/**
 * 计算多个子元素的组合包围盒（EMU）
 */
function computeGroupBoundingBox (boxes: SlideObjectBox[]): { x: number, y: number, cx: number, cy: number } {
	let minX = Infinity
	let minY = Infinity
	let maxX = -Infinity
	let maxY = -Infinity
	for (const box of boxes) {
		const aabb = getRotatedAabb(box)
		if (aabb.minX < minX) minX = aabb.minX
		if (aabb.minY < minY) minY = aabb.minY
		if (aabb.maxX > maxX) maxX = aabb.maxX
		if (aabb.maxY > maxY) maxY = aabb.maxY
	}
	if (!Number.isFinite(minX)) {
		return { x: 0, y: 0, cx: MIN_GROUP_EXTENT_EMU, cy: MIN_GROUP_EXTENT_EMU }
	}
	return {
		x: Math.round(minX),
		y: Math.round(minY),
		cx: Math.max(MIN_GROUP_EXTENT_EMU, Math.round(maxX - minX)),
		cy: Math.max(MIN_GROUP_EXTENT_EMU, Math.round(maxY - minY)),
	}
}

interface RawMemberConfig {
	zRank: number
	slideObj: ISlideObject
	groupId: string | null
	animation: SlideAnimationProps | null
}

/**
 * 合并对象自身 options 与 slide._animationInfo，产出最终的渲染树（含智能裂变编组）与动画计划
 */
export function buildSlideGroupingAndAnimationPlan (
	slide: PresSlide | SlideLayout,
	visualObjects: ISlideObject[],
	getObjectBox: (slideObj: ISlideObject) => SlideObjectBox
): SlideGroupingAndAnimationPlan {
	const presSlide = slide as PresSlide
	const animInfoMap: SlideAnimationInfoMap | undefined = presSlide._animationInfo

	// 1. 解析页面级切页转场（slide.transition 优先，其次 animationInfo.page）
	const transition: SlideTransitionProps | null = presSlide.transition || (animInfoMap?.page as SlideTransitionProps) || null

	// 2. 收集每个视觉对象的编组与动画配置
	const memberConfigs: RawMemberConfig[] = visualObjects.map((slideObj, zRank) => {
		const rawEntry = animInfoMap ? animInfoMap[String(zRank)] : undefined
		const mapEntry: SlideAnimationProps | undefined = (rawEntry && typeof rawEntry === 'object')
			? (rawEntry as SlideAnimationProps)
			: undefined
		const optAnim = slideObj.options?.animation
		const mergedAnim: SlideAnimationProps | null = (optAnim || mapEntry)
			? { ...(mapEntry || {}), ...(optAnim || {}) }
			: null
		const rawGroupId = slideObj.options?.groupId || mergedAnim?.groupId || null
		const groupId = (typeof rawGroupId === 'string' && rawGroupId.trim() && isGroupableObject(slideObj))
			? rawGroupId.trim()
			: null
		return {
			zRank,
			slideObj,
			groupId,
			animation: mergedAnim && isAnimatableObject(slideObj) ? mergedAnim : null,
		}
	})

	// 3. 按 groupId 收集待编组桶（保持首次出现顺序）
	const pendingGroups = new Map<string, RawMemberConfig[]>()
	for (const member of memberConfigs) {
		if (member.groupId) {
			const bucket = pendingGroups.get(member.groupId) || []
			bucket.push(member)
			pendingGroups.set(member.groupId, bucket)
		}
	}

	// 4. 智能裂变编组：将同一 groupId 按 Z-order 连通性拆分为连续子簇
	//    - 连续元素 >= 2：包装为 <p:grpSp> 节点，严格保留原 Z-order
	//    - 连续元素 == 1：保留为单元素节点（不产生多余嵌套），但仍同步参与组动画
	const consumedRanks = new Set<number>()
	const renderNodes: SlideRenderNode[] = []
	const pendingAnimItems: Array<{
		nodeKey: string
		anim: SlideAnimationProps
		forcedTrigger?: NormalizedTrigger
		orderHint: number
	}> = []

	let groupSequence = 0
	for (const [groupId, members] of pendingGroups.entries()) {
		if (members.length === 0) continue
		// 按 Z-order 升序
		members.sort((a, b) => a.zRank - b.zRank)

		// 选出组长动画配置：优先取含动画且 sort 最小的成员（同 sort 取 zRank 最小），避免误取 WITH_PREVIOUS 从属成员
		const animatedMembers = members.filter(m => m.animation)
		let leaderAnim: SlideAnimationProps | null = null
		if (animatedMembers.length > 0) {
			const sortedForLeader = [...animatedMembers].sort((a, b) => {
				const sortA = typeof a.animation.sort === 'number' ? a.animation.sort : 0
				const sortB = typeof b.animation.sort === 'number' ? b.animation.sort : 0
				if (sortA !== sortB) return sortA - sortB
				return a.zRank - b.zRank
			})
			leaderAnim = sortedForLeader[0].animation
		}

		// 连通性聚类：相邻元素 zRank 相差 1 归为同一连续簇，否则裂变
		const clusters: RawMemberConfig[][] = []
		let currentCluster: RawMemberConfig[] = [members[0]]
		clusters.push(currentCluster)
		for (let i = 1; i < members.length; i++) {
			if (members[i].zRank === members[i - 1].zRank + 1) {
				currentCluster.push(members[i])
			} else {
				currentCluster = [members[i]]
				clusters.push(currentCluster)
			}
		}

		clusters.forEach((cluster, clusterIdx) => {
			let nodeKey: string
			if (cluster.length >= 2) {
				groupSequence += 1
				nodeKey = `grp_${groupSequence}_${cluster[0].zRank}`
				const boxes = cluster.map(item => getObjectBox(item.slideObj))
				renderNodes.push({
					kind: 'group',
					groupId,
					groupName: `Group ${groupSequence}`,
					minRank: cluster[0].zRank,
					box: computeGroupBoundingBox(boxes),
					members: cluster.map(item => ({ zRank: item.zRank, slideObj: item.slideObj })),
					nodeKey,
				})
				cluster.forEach(item => consumedRanks.add(item.zRank))
			} else {
				const onlyMember = cluster[0]
				nodeKey = `single_${onlyMember.zRank}`
				renderNodes.push({
					kind: 'single',
					zRank: onlyMember.zRank,
					slideObj: onlyMember.slideObj,
					nodeKey,
				})
				consumedRanks.add(onlyMember.zRank)
			}

			// 组存在动画时，为每个裂变子簇绑定动画；第 2 个起子簇强制 WITH_PREVIOUS 同步入场
			if (leaderAnim) {
				pendingAnimItems.push({
					nodeKey,
					anim: leaderAnim,
					forcedTrigger: clusterIdx > 0 ? 'WITH_PREVIOUS' : undefined,
					orderHint: cluster[0].zRank,
				})
			}
		})
	}

	// 5. 补充所有未编组的普通元素，并按原始 Z-order 排序还原渲染顺序
	for (const member of memberConfigs) {
		if (consumedRanks.has(member.zRank)) continue
		const nodeKey = `single_${member.zRank}`
		renderNodes.push({
			kind: 'single',
			zRank: member.zRank,
			slideObj: member.slideObj,
			nodeKey,
		})
		if (member.animation) {
			pendingAnimItems.push({
				nodeKey,
				anim: member.animation,
				orderHint: member.zRank,
			})
		}
	}

	renderNodes.sort((a, b) => {
		const rankA = a.kind === 'group' ? a.minRank : a.zRank
		const rankB = b.kind === 'group' ? b.minRank : b.zRank
		return rankA - rankB
	})

	// 6. 按 sort 升序分桶，生成最终时间轴任务列表
	const sortBuckets = new Map<number, typeof pendingAnimItems>()
	for (const item of pendingAnimItems) {
		const sortVal = typeof item.anim.sort === 'number' && Number.isFinite(item.anim.sort) ? item.anim.sort : 0
		const bucket = sortBuckets.get(sortVal) || []
		bucket.push(item)
		sortBuckets.set(sortVal, bucket)
	}

	const sortedKeys = Array.from(sortBuckets.keys()).sort((a, b) => a - b)
	const animationTasks: ResolvedAnimationTask[] = []

	for (const sortKey of sortedKeys) {
		const batch = sortBuckets.get(sortKey) || []
		batch.forEach((item, idxInBatch) => {
			const explicitTrigger = item.forcedTrigger || normalizeTriggerType(item.anim.triggerType)
			const triggerType: NormalizedTrigger = explicitTrigger || (idxInBatch === 0 ? 'ON_CLICK' : 'WITH_PREVIOUS')
			animationTasks.push({
				nodeKey: item.nodeKey,
				type: item.anim.type || 'fade-in',
				triggerType,
				durationMs: resolveDurationMs(item.anim),
				delayMs: resolveDelayMs(item.anim),
				sort: sortKey,
			})
		})
	}

	return {
		renderNodes,
		animationTasks,
		transition,
	}
}

/**
 * 解析切页转场配置，输出标准 <p:transition> XML
 */
export function makeXmlTransition (transition: SlideTransitionProps | null | undefined): string {
	if (!transition) return ''

	let enterKey = ''
	if (typeof transition === 'string') {
		enterKey = transition
	} else if (typeof transition === 'object') {
		if (typeof transition.type === 'string') {
			enterKey = transition.type
		} else if (transition.type && typeof transition.type === 'object' && typeof transition.type.enter === 'string') {
			enterKey = transition.type.enter
		} else if (typeof transition.enter === 'string') {
			enterKey = transition.enter
		}
	}

	const innerXml = SLIDE_TRANSITION_XML_MAP[enterKey]
	if (!innerXml) return ''

	const speed = (typeof transition === 'object' && transition.speed) ? transition.speed : 'med'
	return `<p:transition spd="${encodeXmlEntities(speed)}">${innerXml}</p:transition>`
}

/**
 * 生成单个 <p:set> 节点：动画开始瞬间将目标对象设为可见
 */
function makeVisibilitySetXml (spId: number, nextCtnId: () => number): string {
	return (
		'<p:set><p:cBhvr>' +
		`<p:cTn id="${nextCtnId()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
		`<p:tgtEl><p:spTgt spid="${spId}"/></p:tgtEl>` +
		'<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>' +
		'</p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>'
	)
}

/**
 * 生成线性数值属性动画 <p:anim>（用于飞入、缩放、拉伸、旋转等）
 */
function makeLinearAnimXml (params: {
	spId: number
	nextCtnId: () => number
	attrName: string
	durMs: number
	fromVal: string | number
	toVal: string | number
	additiveBase?: boolean
}): string {
	const additiveAttr = params.additiveBase ? ' additive="base"' : ''
	const fromXml = typeof params.fromVal === 'number'
		? `<p:fltVal val="${params.fromVal}"/>`
		: `<p:strVal val="${params.fromVal}"/>`
	const toXml = typeof params.toVal === 'number'
		? `<p:fltVal val="${params.toVal}"/>`
		: `<p:strVal val="${params.toVal}"/>`

	return (
		'<p:anim calcmode="lin" valueType="num">' +
		`<p:cBhvr${additiveAttr}>` +
		`<p:cTn id="${params.nextCtnId()}" dur="${params.durMs}" fill="hold"/>` +
		`<p:tgtEl><p:spTgt spid="${params.spId}"/></p:tgtEl>` +
		`<p:attrNameLst><p:attrName>${params.attrName}</p:attrName></p:attrNameLst>` +
		'</p:cBhvr>' +
		'<p:tavLst>' +
		`<p:tav tm="0"><p:val>${fromXml}</p:val></p:tav>` +
		`<p:tav tm="${TIMELINE_FULL_PCT}"><p:val>${toXml}</p:val></p:tav>` +
		'</p:tavLst>' +
		'</p:anim>'
	)
}

/**
 * 生成滤镜类进入动画 <p:animEffect>（fade / wipe / barn / wheel）
 */
function makeAnimEffectXml (spId: number, nextCtnId: () => number, filter: string, durMs: number, withStCond = false): string {
	const ctnXml = withStCond
		? `<p:cTn id="${nextCtnId()}" dur="${durMs}"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>`
		: `<p:cTn id="${nextCtnId()}" dur="${durMs}"/>`
	return (
		`<p:animEffect transition="in" filter="${filter}">` +
		`<p:cBhvr>${ctnXml}<p:tgtEl><p:spTgt spid="${spId}"/></p:tgtEl></p:cBhvr>` +
		'</p:animEffect>'
	)
}

/**
 * 生成弹跳（Bounce）物理曲线组合行为节点（100% 复刻 PowerPoint / Aspose 效果）
 */
function makeBounceBehaviorsXml (spId: number, durMs: number, nextCtnId: () => number): string {
	let xml = makeAnimEffectXml(spId, nextCtnId, 'wipe(down)', Math.max(1, Math.round(durMs * BOUNCE_WIPE_RATIO)), true)

	// 水平位移
	const moveXDur = Math.max(1, Math.round(durMs * BOUNCE_MOVE_X_RATIO))
	xml +=
		'<p:anim calcmode="lin" valueType="num"><p:cBhvr>' +
		`<p:cTn id="${nextCtnId()}" dur="${moveXDur}" tmFilter="0,0; 0.14,0.36; 0.43,0.73; 0.71,0.91; 1.0,1.0"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
		`<p:tgtEl><p:spTgt spid="${spId}"/></p:tgtEl>` +
		'<p:attrNameLst><p:attrName>ppt_x</p:attrName></p:attrNameLst>' +
		'</p:cBhvr><p:tavLst>' +
		'<p:tav tm="0"><p:val><p:strVal val="#ppt_x-0.25"/></p:val></p:tav>' +
		`<p:tav tm="${TIMELINE_FULL_PCT}"><p:val><p:strVal val="#ppt_x"/></p:val></p:tav>` +
		'</p:tavLst></p:anim>'

	// 四次衰减弹跳的垂直正弦轨迹
	for (const stage of BOUNCE_FALL_STAGES) {
		const stageDelay = Math.round(durMs * stage.delayRatio)
		const stageDur = Math.max(1, Math.round(durMs * stage.durRatio))
		xml +=
			'<p:anim calcmode="lin" valueType="num"><p:cBhvr>' +
			`<p:cTn id="${nextCtnId()}" dur="${stageDur}" tmFilter="${stage.tmFilter}"><p:stCondLst><p:cond delay="${stageDelay}"/></p:stCondLst></p:cTn>` +
			`<p:tgtEl><p:spTgt spid="${spId}"/></p:tgtEl>` +
			'<p:attrNameLst><p:attrName>ppt_y</p:attrName></p:attrNameLst>' +
			'</p:cBhvr><p:tavLst>' +
			`<p:tav tm="0" fmla="#ppt_y-sin(pi*$)/${stage.divisor}"><p:val><p:fltVal val="${stage.startVal}"/></p:val></p:tav>` +
			`<p:tav tm="${TIMELINE_FULL_PCT}"><p:val><p:fltVal val="1"/></p:val></p:tav>` +
			'</p:tavLst></p:anim>'
	}

	// 四次触底压扁回弹缩放
	for (const stage of BOUNCE_SQUASH_STAGES) {
		const squashDelay = Math.round(durMs * stage.squashDelayRatio)
		const squashDur = Math.max(1, Math.round(durMs * stage.squashDurRatio))
		const recoverDelay = Math.round(durMs * stage.recoverDelayRatio)
		const recoverDur = Math.max(1, Math.round(durMs * stage.recoverDurRatio))
		xml +=
			'<p:animScale><p:cBhvr>' +
			`<p:cTn id="${nextCtnId()}" dur="${squashDur}"><p:stCondLst><p:cond delay="${squashDelay}"/></p:stCondLst></p:cTn>` +
			`<p:tgtEl><p:spTgt spid="${spId}"/></p:tgtEl>` +
			`</p:cBhvr><p:to x="${BOUNCE_SCALE_FULL}" y="${stage.squashY}"/></p:animScale>`
		xml +=
			'<p:animScale><p:cBhvr>' +
			`<p:cTn id="${nextCtnId()}" dur="${recoverDur}" decel="${BOUNCE_DECEL}"><p:stCondLst><p:cond delay="${recoverDelay}"/></p:stCondLst></p:cTn>` +
			`<p:tgtEl><p:spTgt spid="${spId}"/></p:tgtEl>` +
			`</p:cBhvr><p:to x="${BOUNCE_SCALE_FULL}" y="${BOUNCE_SCALE_FULL}"/></p:animScale>`
	}

	return xml
}

/**
 * 根据动画种类组装具体的行为子节点（<p:childTnLst> 内部 XML）
 */
function makeEffectBehaviorsXml (config: EntrancePresetConfig, spId: number, durMs: number, nextCtnId: () => number): string {
	let xml = makeVisibilitySetXml(spId, nextCtnId)

	switch (config.kind) {
		case 'fade':
			xml += makeAnimEffectXml(spId, nextCtnId, 'fade', durMs)
			break
		case 'flyTop':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_x', durMs, fromVal: '#ppt_x', toVal: '#ppt_x', additiveBase: true })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_y', durMs, fromVal: '0-#ppt_h/2', toVal: '#ppt_y', additiveBase: true })
			break
		case 'flyBottom':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_x', durMs, fromVal: '#ppt_x', toVal: '#ppt_x', additiveBase: true })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_y', durMs, fromVal: '1+#ppt_h/2', toVal: '#ppt_y', additiveBase: true })
			break
		case 'flyLeft':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_x', durMs, fromVal: '0-#ppt_w/2', toVal: '#ppt_x', additiveBase: true })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_y', durMs, fromVal: '#ppt_y', toVal: '#ppt_y', additiveBase: true })
			break
		case 'flyRight':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_x', durMs, fromVal: '1+#ppt_w/2', toVal: '#ppt_x', additiveBase: true })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_y', durMs, fromVal: '#ppt_y', toVal: '#ppt_y', additiveBase: true })
			break
		case 'growAndTurn':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_w', durMs, fromVal: 0, toVal: '#ppt_w' })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_h', durMs, fromVal: 0, toVal: '#ppt_h' })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'style.rotation', durMs, fromVal: GROW_AND_TURN_START_DEG, toVal: 0 })
			xml += makeAnimEffectXml(spId, nextCtnId, 'fade', durMs)
			break
		case 'zoom':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_w', durMs, fromVal: 0, toVal: '#ppt_w' })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_h', durMs, fromVal: 0, toVal: '#ppt_h' })
			break
		case 'stretchAcross':
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_w', durMs, fromVal: 0, toVal: '#ppt_w' })
			xml += makeLinearAnimXml({ spId, nextCtnId, attrName: 'ppt_h', durMs, fromVal: '#ppt_h', toVal: '#ppt_h' })
			break
		case 'wipeTop':
			xml += makeAnimEffectXml(spId, nextCtnId, 'wipe(up)', durMs)
			break
		case 'wipeLeft':
			xml += makeAnimEffectXml(spId, nextCtnId, 'wipe(left)', durMs)
			break
		case 'splitVerticalIn':
			xml += makeAnimEffectXml(spId, nextCtnId, 'barn(inVertical)', durMs)
			break
		case 'wheel1':
			xml += makeAnimEffectXml(spId, nextCtnId, 'wheel(1)', durMs)
			break
		case 'bounce':
			xml += makeBounceBehaviorsXml(spId, durMs, nextCtnId)
			break
		default:
			xml += makeAnimEffectXml(spId, nextCtnId, 'fade', durMs)
			break
	}

	return xml
}

interface TimingStepBucket {
	isAutoStart: boolean
	effects: BoundAnimationTask[]
}

interface TimingClickGroup {
	autoStartOnSlideBegin: boolean
	steps: TimingStepBucket[]
}

/** 已绑定 spId 的背景音乐播放配置 */
export interface BoundBackgroundMusicTask {
	spId: number
	volume: number
	loop: boolean
	playAcrossSlides: boolean
	hideAtShowing: boolean
}

/**
 * 将已绑定 spId 的动画任务列表与可选背景音乐生成标准 OOXML <p:timing> 节点
 */
export function makeXmlTiming (tasks: BoundAnimationTask[], backgroundMusic?: BoundBackgroundMusicTask | null): string {
	const hasTasks = Array.isArray(tasks) && tasks.length > 0
	const hasBgm = Boolean(backgroundMusic && typeof backgroundMusic.spId === 'number')
	if (!hasTasks && !hasBgm) return ''

	// 1. 将扁平动画列表折叠为 PowerPoint 标准的三级结构：clickGroup -> step(afterGroup) -> effect
	const clickGroups: TimingClickGroup[] = []

	for (const task of (tasks || [])) {
		if (clickGroups.length === 0) {
			// 第 1 个动画如果是 AFTER_PREVIOUS / WITH_PREVIOUS，需要进页自动触发
			const autoStart = task.triggerType !== 'ON_CLICK'
			clickGroups.push({
				autoStartOnSlideBegin: autoStart,
				steps: [{ isAutoStart: autoStart, effects: [task] }],
			})
			continue
		}

		if (task.triggerType === 'ON_CLICK') {
			clickGroups.push({
				autoStartOnSlideBegin: false,
				steps: [{ isAutoStart: false, effects: [task] }],
			})
			continue
		}

		const currentClickGroup = clickGroups[clickGroups.length - 1]
		if (task.triggerType === 'WITH_PREVIOUS') {
			currentClickGroup.steps[currentClickGroup.steps.length - 1].effects.push(task)
		} else {
			// AFTER_PREVIOUS：在当前 clickGroup 内新起一个串行 step
			currentClickGroup.steps.push({ isAutoStart: true, effects: [task] })
		}
	}

	// 2. 序列化时间轴树（tmRoot=1, mainSeq=2, 其余依次自增）
	let ctnIdSeq = 2
	const nextCtnId = (): number => {
		ctnIdSeq += 1
		return ctnIdSeq
	}
	let grpIdSeq = 0
	const bldEntries: string[] = []
	let clickParsXml = ''

	// 2a. 若存在背景音乐，生成 dur=0 的 playFrom(0.0) mediacall，并挂载到进页自动播放组首位
	const makeBgmPlayStepXml = (): string => {
		const stepId = nextCtnId()
		const effectId = nextCtnId()
		const cmdCtnId = nextCtnId()
		grpIdSeq += 1
		return (
			'<p:par>' +
			`<p:cTn id="${stepId}" fill="hold" nodeType="afterGroup">` +
			'<p:stCondLst><p:cond delay="0"/></p:stCondLst>' +
			'<p:childTnLst><p:par>' +
			`<p:cTn id="${effectId}" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" grpId="${grpIdSeq}" nodeType="afterEffect">` +
			'<p:stCondLst><p:cond delay="0"/></p:stCondLst>' +
			'<p:childTnLst>' +
			'<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr>' +
			`<p:cTn id="${cmdCtnId}" dur="0" fill="hold"/>` +
			`<p:tgtEl><p:spTgt spid="${backgroundMusic.spId}"/></p:tgtEl>` +
			'</p:cBhvr></p:cmd>' +
			'</p:childTnLst></p:cTn>' +
			'</p:par></p:childTnLst></p:cTn></p:par>'
		)
	}

	let bgmInjected = !hasBgm
	if (hasBgm && (clickGroups.length === 0 || !clickGroups[0].autoStartOnSlideBegin)) {
		// 首页无动画或首个动画为手动点击时，单独前置一个进页自动播放的 clickPar 来启动背景音乐
		const autoClickParId = nextCtnId()
		clickParsXml +=
			'<p:par>' +
			`<p:cTn id="${autoClickParId}" fill="hold" nodeType="clickPar">` +
			'<p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst>' +
			`<p:childTnLst>${makeBgmPlayStepXml()}</p:childTnLst>` +
			'</p:cTn></p:par>'
		bgmInjected = true
	}

	for (let cgIdx = 0; cgIdx < clickGroups.length; cgIdx++) {
		const clickGroup = clickGroups[cgIdx]
		const clickParId = nextCtnId()
		// 进页自动触发的 clickGroup 同时监听 mainSeq(id=2) 的 onBegin 事件；手动点击组仅使用 delay="indefinite"
		const clickStCondXml = clickGroup.autoStartOnSlideBegin
			? '<p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst>'
			: '<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>'

		let stepsXml = ''
		if (!bgmInjected && cgIdx === 0 && clickGroup.autoStartOnSlideBegin) {
			stepsXml += makeBgmPlayStepXml()
			bgmInjected = true
		}

		let accumulatedMs = 0

		for (let stepIdx = 0; stepIdx < clickGroup.steps.length; stepIdx++) {
			const step = clickGroup.steps[stepIdx]
			const stepCtnId = nextCtnId()
			const stepDelayMs = stepIdx === 0 ? 0 : accumulatedMs

			let effectsXml = ''
			let maxStepSpanMs = 0

			for (let effectIdx = 0; effectIdx < step.effects.length; effectIdx++) {
				const task = step.effects[effectIdx]
				const effectCtnId = nextCtnId()
				grpIdSeq += 1
				const grpId = grpIdSeq
				const preset = ENTRANCE_ANIMATION_MAP[task.type] || DEFAULT_ENTRANCE_CONFIG

				let nodeType: 'clickEffect' | 'withEffect' | 'afterEffect'
				if (task.triggerType === 'ON_CLICK') {
					nodeType = 'clickEffect'
				} else if (task.triggerType === 'WITH_PREVIOUS') {
					nodeType = 'withEffect'
				} else {
					nodeType = 'afterEffect'
				}

				const behaviorsXml = makeEffectBehaviorsXml(preset, task.spId, task.durationMs, nextCtnId)
				effectsXml +=
					'<p:par>' +
					`<p:cTn id="${effectCtnId}" presetID="${preset.presetID}" presetClass="entr" presetSubtype="${preset.presetSubtype}" fill="hold" grpId="${grpId}" nodeType="${nodeType}">` +
					`<p:stCondLst><p:cond delay="${task.delayMs}"/></p:stCondLst>` +
					`<p:childTnLst>${behaviorsXml}</p:childTnLst>` +
					'</p:cTn>' +
					'</p:par>'

				bldEntries.push(`<p:bldP spid="${task.spId}" grpId="${grpId}" animBg="1"/>`)

				const effectSpanMs = task.delayMs + task.durationMs
				if (effectSpanMs > maxStepSpanMs) {
					maxStepSpanMs = effectSpanMs
				}
			}

			accumulatedMs = stepDelayMs + maxStepSpanMs
			stepsXml +=
				'<p:par>' +
				`<p:cTn id="${stepCtnId}" fill="hold" nodeType="afterGroup">` +
				`<p:stCondLst><p:cond delay="${stepDelayMs}"/></p:stCondLst>` +
				`<p:childTnLst>${effectsXml}</p:childTnLst>` +
				'</p:cTn>' +
				'</p:par>'
		}

		clickParsXml +=
			'<p:par>' +
			`<p:cTn id="${clickParId}" fill="hold" nodeType="clickPar">` +
			`${clickStCondXml}` +
			`<p:childTnLst>${stepsXml}</p:childTnLst>` +
			'</p:cTn>' +
			'</p:par>'
	}

	// 3. 拼装背景音乐媒体控制节点 <p:audio>（与 mainSeq 并列在 tmRoot.childTnLst 下）
	let bgmAudioNodeXml = ''
	if (hasBgm) {
		const mediaCtnId = nextCtnId()
		const rawVol = typeof backgroundMusic.volume === 'number' && Number.isFinite(backgroundMusic.volume)
			? backgroundMusic.volume
			: DEFAULT_BGM_VOLUME_RATIO
		const clampedVol = Math.max(0, Math.min(1, rawVol))
		const ooxmlVol = Math.round(clampedVol * AUDIO_VOLUME_MAX)
		const muteAttr = ooxmlVol === 0 ? ' mute="1"' : ''
		const numSld = backgroundMusic.playAcrossSlides ? BGM_ACROSS_SLIDES_COUNT : BGM_SINGLE_SLIDE_COUNT
		const showWhenStoppedAttr = backgroundMusic.hideAtShowing ? ' showWhenStopped="0"' : ''
		const repeatAttr = backgroundMusic.loop ? ' repeatCount="indefinite"' : ''

		bgmAudioNodeXml =
			'<p:audio>' +
			`<p:cMediaNode vol="${ooxmlVol}"${muteAttr} numSld="${numSld}"${showWhenStoppedAttr}>` +
			`<p:cTn id="${mediaCtnId}"${repeatAttr} fill="hold" display="0">` +
			'<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>' +
			'<p:endCondLst>' +
			'<p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>' +
			'<p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>' +
			'</p:endCondLst>' +
			'</p:cTn>' +
			`<p:tgtEl><p:spTgt spid="${backgroundMusic.spId}"/></p:tgtEl>` +
			'</p:cMediaNode>' +
			'</p:audio>'
	}

	const bldLstXml = bldEntries.length > 0 ? `<p:bldLst>${bldEntries.join('')}</p:bldLst>` : ''

	return (
		'<p:timing>' +
		'<p:tnLst>' +
		'<p:par>' +
		'<p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">' +
		'<p:childTnLst>' +
		'<p:seq concurrent="1" nextAc="seek">' +
		'<p:cTn id="2" dur="indefinite" nodeType="mainSeq">' +
		`<p:childTnLst>${clickParsXml}</p:childTnLst>` +
		'</p:cTn>' +
		'<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>' +
		'<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>' +
		'</p:seq>' +
		`${bgmAudioNodeXml}` +
		'</p:childTnLst>' +
		'</p:cTn>' +
		'</p:par>' +
		'</p:tnLst>' +
		`${bldLstXml}` +
		'</p:timing>'
	)
}
