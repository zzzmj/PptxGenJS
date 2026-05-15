const assert = require('node:assert/strict')

const PptxGenJSModule = require('../dist/pptxgen.cjs.js')
const PptxGenJS = PptxGenJSModule.default || PptxGenJSModule

async function buildPresentation() {
	const pptx = new PptxGenJS()
	const repeatedText = 'compression-check '.repeat(1500)

	for (let idx = 0; idx < 8; idx++) {
		const slide = pptx.addSlide()
		slide.addText(`${idx}: ${repeatedText}`, {
			x: 0.25,
			y: 0.25,
			w: 9,
			h: 4.5,
			fontSize: 10,
			fit: 'shrink',
		})
	}

	return pptx
}

async function main() {
	const uncompressed = await (await buildPresentation()).write({
		outputType: 'nodebuffer',
		compression: false,
	})
	const compressed = await (await buildPresentation()).write({
		outputType: 'nodebuffer',
		compression: true,
	})

	assert(
		compressed.length < uncompressed.length * 0.75,
		`Expected compression=true to reduce nodebuffer output. uncompressed=${uncompressed.length}, compressed=${compressed.length}`
	)

	console.log(`compression=true reduced nodebuffer output from ${uncompressed.length} to ${compressed.length} bytes`)
}

main().catch(err => {
	console.error(err)
	process.exit(1)
})
