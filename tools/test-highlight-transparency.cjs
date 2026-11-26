const assert = require('node:assert/strict')
const JSZip = require('jszip')
const PptxGenJS = require('../dist/pptxgen.cjs.js')

async function main () {
	const cases = [
		['legacy', '00FF00', null],
		['opaque', { color: '00FF00', transparency: 0 }, null],
		['default', { color: '00FF00' }, null],
		['partial', { color: '00FF00', transparency: 65 }, 35000],
		['transparent', { color: '00FF00', transparency: 100 }, 0],
		['fraction', { color: '00FF00', transparency: 12.3456 }, 87654],
		['negative', { color: '00FF00', transparency: -10 }, null],
		['overflow', { color: '00FF00', transparency: 120 }, 0],
		['nan', { color: '00FF00', transparency: NaN }, null],
		['infinite', { color: '00FF00', transparency: Infinity }, null],
		['scheme', { color: 'accent1', transparency: 50 }, 50000],
	]
	const ppt = new PptxGenJS()
	for (const [label, highlight] of cases) {
		const slide = ppt.addSlide()
		// 同时验证富文本和表格文字，且不能改变独立的字体透明度。
		slide.addText([{ text: label, options: { highlight, color: 'FF0000', transparency: 20 } }], { x: 0, y: 0, w: 5, h: 1 })
		slide.addTable([[{ text: label, options: { highlight } }]], { x: 0, y: 2, w: 5 })
	}
	const zip = await JSZip.loadAsync(await ppt.write({ outputType: 'nodebuffer' }))
	for (let i = 0; i < cases.length; i++) {
		const [label, highlight, alpha] = cases[i]
		const xml = await zip.file(`ppt/slides/slide${i + 1}.xml`).async('string')
		const color = typeof highlight === 'string' ? highlight : highlight.color
		const colorTag = color === 'accent1' ? 'schemeClr' : 'srgbClr'
		const expected = alpha === null
			? `<a:highlight><a:${colorTag} val="${color}"/></a:highlight>`
			: `<a:highlight><a:${colorTag} val="${color}"><a:alpha val="${alpha}"/></a:${colorTag}></a:highlight>`
		const highlights = xml.match(/<a:highlight>.*?<\/a:highlight>/g) || []
		assert(highlights.length >= 2, `${label}: text and table highlights missing`)
		assert(highlights.every(value => value === expected), `${label}: ${highlights.join(', ')}`)
		assert(xml.includes('<a:alpha val="80000"/>'), `${label}: text transparency changed`)
	}
	console.log(`Passed ${cases.length} highlight cases (text + table) against generated PPTX XML`)
}
main().catch(error => { console.error(error); process.exitCode = 1 })
