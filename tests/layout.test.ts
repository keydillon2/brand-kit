import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutPage, type TextRun } from '../lib/brand-kit/layout'
import { encodePng } from '../lib/brand-kit/png'
import { pictureNote } from '../lib/brand-kit/pages'
import {
  mergeModelSections,
  pageNeedsPictureRead,
  projectInstructions,
  renderBrandKit,
  sectionsFromPages,
  stripInventedHex,
  summaryFromKit,
  unreadLines,
  type PageRead,
  type SectionBodies,
} from '../lib/brand-kit/sections'

function run(text: string, x: number, y: number, width = text.length * 6): TextRun {
  return { text, x, y, width, height: 12 }
}

test('columns are read left then right, not mixed together', () => {
  const markdown = layoutPage(
    [
      run('Voice', 40, 40, 40),
      run('Color', 360, 40, 40),
      run('We speak plainly in public notes.', 40, 70, 180),
      run('Forest', 360, 70, 50),
      run('#1F6B4F', 430, 70, 70),
    ],
    600,
  )
  assert.ok(markdown.indexOf('Voice') < markdown.indexOf('Color'))
  assert.ok(markdown.indexOf('We speak plainly') < markdown.indexOf('Forest'))
  assert.match(markdown, /#1F6B4F/)
})

test('aligned wide gaps become a markdown table', () => {
  const markdown = layoutPage(
    [
      run('Name', 40, 40, 40),
      run('Hex', 220, 40, 30),
      run('Forest', 40, 64, 50),
      run('#1F6B4F', 220, 64, 70),
    ],
    400,
  )
  assert.match(markdown, /\| Name \| Hex \|/)
  assert.match(markdown, /\| Forest \| #1F6B4F \|/)
})

test('the kit always uses the same section order and keeps leftover lines', () => {
  const pages: PageRead[] = [
    {
      page: 1,
      status: 'text',
      markdown: [
        '## Voice',
        'We speak plainly and we do not dress it up.',
        '',
        '## Colors',
        'Forest #1F6B4F is the accent.',
        '',
        'Customers asked for a calmer tone in every public note.',
      ].join('\n'),
    },
    {
      page: 2,
      status: 'unread',
      markdown: '',
      note: 'Page 2 looks like a picture. Brand Kit could not pull an image out of the PDF.',
    },
  ]
  const markdown = renderBrandKit('Acme', sectionsFromPages(pages), unreadLines(pages))
  const order = [
    '## Overview',
    '## Positioning',
    '## Audience',
    '## Voice and tone',
    '## Messaging and approved claims',
    "## Do's and don'ts",
    '## Visual identity',
    '### Colors',
    '### Typography',
    '### Logo usage',
    '## Other notes from the PDF',
    '## Pages we could not read',
  ]
  let cursor = -1
  for (const heading of order) {
    const at = markdown.indexOf(heading)
    assert.ok(at > cursor, heading)
    cursor = at
  }
  assert.match(markdown, /We speak plainly/)
  assert.match(markdown, /#1F6B4F/)
  assert.match(markdown, /calmer tone/)
  assert.match(markdown, /Page 2 looks like a picture/)
  assert.equal(pageNeedsPictureRead('Logo'), true)
  assert.equal(pageNeedsPictureRead('We speak plainly.'), false)
  assert.equal(pageNeedsPictureRead(''), true)
})

test('a hex code the model invented is removed, and omitted source lines come back', () => {
  const local = {
    overview: '',
    positioning: '',
    audience: '',
    voice: 'We speak plainly and we do not dress it up.',
    messaging: '',
    dos: '',
    colors: 'Forest #1F6B4F is the accent.',
    typography: '',
    logo: '',
    other: 'Customers asked for a calmer tone in every public note.',
  } satisfies SectionBodies
  const source = `${local.voice}\n${local.colors}\n${local.other}`
  assert.match(stripInventedHex('Ink #AABBCC beside Forest #1F6B4F', source), /#1F6B4F/)
  assert.doesNotMatch(stripInventedHex('Ink #AABBCC beside Forest #1F6B4F', source), /#AABBCC/)

  const merged = mergeModelSections(
    local,
    {
      voice: 'Not found in this PDF.',
      colors: 'Forest #AABBCC',
      other: '',
    },
    source,
  )
  const markdown = renderBrandKit('Acme', merged, [])
  assert.match(markdown, /We speak plainly/)
  assert.match(markdown, /calmer tone/)
  assert.doesNotMatch(markdown, /#AABBCC/)
  assert.match(markdown, /#1F6B4F/)
})

test('project instructions and the short summary stay useful', () => {
  const kit = renderBrandKit(
    'Acme',
    {
      overview: 'Acme makes calm tools.',
      positioning: '',
      audience: '',
      voice: 'We speak plainly.',
      messaging: '',
      dos: 'Do not shout.',
      colors: '',
      typography: '',
      logo: '',
      other: '',
    },
    [],
  )
  const instructions = projectInstructions(kit)
  assert.match(instructions, /do not guess/i)
  assert.match(instructions, /We speak plainly/)
  const summary = summaryFromKit(kit)
  assert.match(summary, /## Voice and tone/)
  assert.match(summary, /brand-kit.md/)
  assert.match(pictureNote(4, 'limit'), /not forgotten/)
})

test('a png can be encoded without a graphics library', () => {
  const rgba = new Uint8Array(2 * 2 * 4)
  rgba[0] = 31
  rgba[1] = 107
  rgba[2] = 79
  rgba[3] = 255
  const png = encodePng(2, 2, rgba)
  assert.equal(png[0], 137)
  assert.equal(png[1], 80)
  assert.equal(png[2], 78)
  assert.equal(png[3], 71)
})
