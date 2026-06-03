const assert = require('node:assert/strict')
const path = require('node:path')
const JSZip = require('jszip')

const modulePath = process.env.PPTXGENJS_MODULE || '../dist/pptxgen.cjs.js'
const PptxGenJSModule = require(path.resolve(__dirname, modulePath))
const PptxGenJS = PptxGenJSModule.default || PptxGenJSModule

async function main() {
	const pptx = new PptxGenJS()
	const slide = pptx.addSlide()

	slide.addImage({
		path: 'https-oss.jianzeppt.com/userPic/7364752/1599b97d988d796376e49b20fff41823.png',
		x: 0,
		y: 0,
		w: 1,
		h: 1,
	})

	const buffer = await pptx.write({
		outputType: 'nodebuffer',
		compression: false,
	})
	const zip = await JSZip.loadAsync(buffer)
	const mediaFiles = Object.keys(zip.files).filter(name => /^ppt\/media\/image-.*\.png$/.test(name))

	assert.ok(Buffer.isBuffer(buffer), 'expected nodebuffer output')
	assert.equal(mediaFiles.length, 1, 'invalid image URL should be replaced with one placeholder image')
	console.log(`invalid image URL was replaced with placeholder: ${mediaFiles.join(', ')}`)
}

main().catch(err => {
	console.error(err)
	process.exit(1)
})
