const assert = require('node:assert/strict')
const JSZip = require('jszip')

const PptxGenJSModule = require('../dist/pptxgen.cjs.js')
const PptxGenJS = PptxGenJSModule.default || PptxGenJSModule

const PNG_1X1 =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII='

async function main() {
	const pptx = new PptxGenJS()

	for (let idx = 0; idx < 2; idx++) {
		const slide = pptx.addSlide()
		slide.addImage({
			data: `data:image/png;base64,${PNG_1X1}`,
			x: 0,
			y: 0,
			w: 1,
			h: 1,
		})
	}

	const buffer = await pptx.write({
		outputType: 'nodebuffer',
		compression: false,
	})
	const zip = await JSZip.loadAsync(buffer)
	const mediaFiles = Object.keys(zip.files).filter(name => /^ppt\/media\/image-.*\.png$/.test(name))

	assert.deepEqual(mediaFiles, ['ppt/media/image-1-1.png'])
	console.log(`duplicate image media was written once: ${mediaFiles.join(', ')}`)
}

main().catch(err => {
	console.error(err)
	process.exit(1)
})
