# Asset licenses

This inventory covers Offerbound's public assets and the artwork and fonts
distributed in the production application and its résumé exports.
Dependencies retain their [separate terms](licensing.md).

## Artwork and icons

- **Prism.** Copyright 2026 Xin Zhang. The project owner created the
  [original Orbit mesh](https://github.com/x7n/offerbound/commit/cddf50b),
  exported the 32 px light and dark [favicon variants](https://github.com/x7n/offerbound/commit/f98ab00),
  and added the neutral [chat variants](https://github.com/x7n/offerbound/pull/132)
  with an angled speech-bubble tail. The commits identify the shipped
  versions. The artwork can be redistributed with Offerbound under
  [Apache-2.0](../LICENSE), subject to section 6 on marks. Preserve the
  copyright and license when redistributing. See
  [Offerbound's build notice](../public/licenses/Offerbound.txt).
- **Interface glyphs.** Lucide React 1.96.0 supplies generic icons, including
  the braces used beside provider names. Copyright 2026 Lucide Icons and
  Contributors (ISC) and 2013–present Cole Bemis (MIT for the icons derived
  from Feather). Redistribution and modification require retaining the
  applicable notices. The build copies the package's complete license to
  `/licenses/Lucide.txt`.
- **Drawing editor UI.** The interface artwork bundled by Excalidraw
  0.18.1 is covered by its [MIT license](https://github.com/excalidraw/excalidraw/blob/v0.18.1/LICENSE).
  Copyright 2020 Excalidraw. The build serves the
  [upstream notice](../public/licenses/Excalidraw.txt).

## Résumé fonts

PDF exports subset and embed the regular and bold faces of Noto Sans
(font 2.015, Expo package 0.4.2) and Noto Sans SC (font 2.004-H2, Expo
package 0.4.4). The package sources are under
[Expo Google Fonts](https://github.com/expo/google-fonts/tree/main/font-packages).
The browser receives the upstream TTFs unchanged, with their
`LICENSE_FONT` files served at `/resume-fonts/NotoSans.txt` and
`/resume-fonts/NotoSansSC.txt`. These retain the copyright notices for the
Noto Project Authors and Adobe, respectively. Adobe reserves the name
Source. The SIL Open Font License 1.1 permits embedding without imposing
terms on the document itself. Standalone redistribution and modification
must preserve the font license and respect reserved names. DOCX uses
font references. The application shell uses system fonts.
See the [SIL embedding guidance](https://openfontlicense.org/ofl-faq/).

PDFKit 0.21.0 is MIT-licensed, copyright 2014 Devon Govett. The build
copies the installed package's license to `/licenses/PDFKit.txt`. PDFKit
also ships Core 14 font metrics in converted JavaScript tables and a standard
sRGB profile. The metrics describe fonts and contain no glyph outlines. The
[Adobe metrics notice](../public/licenses/Adobe-Core14.txt) identifies the
upstream conversion and preserves the metrics notices.
The [ICC redistribution terms](https://www.color.org/faqs/) allow distribution
of the unchanged sRGB profile, which retains its embedded 2015 International
Color Consortium copyright.

PDF.js 6.5.438 reads PDFs in a browser worker. The build serves the upstream
Apache-2.0 license, the Mozilla Foundation copyright and upstream worker
header, and the JBIG2, OpenJPEG and qcms decoder notices at
`/licenses/PDF.js.txt`. Next.js bundles and minifies the reader and worker.

## Drawing fonts

The source for local drawing fonts is the pinned
[Excalidraw 0.18.1 font tree](https://github.com/excalidraw/excalidraw/tree/v0.18.1/packages/excalidraw/fonts).
The app serves byte-for-byte upstream files. The table uses version
information from the distributed font metadata. Assistant also ships in the
bundled Excalidraw stylesheet. The app preserves the notices at `/licenses/`.

<!-- markdownlint-disable MD013 -->

| Family | Font version | License and attribution |
| --- | --- | --- |
| Assistant | 3.000 | OFL 1.1. Assistant Project and Source Sans Pro Authors. Adobe reserves Source. |
| Cascadia Code | 2005.150 | Microsoft 2020, under the font's embedded [OFL-based grant](../public/licenses/Cascadia-Code.txt). Retain the copyright and full grant, preserve any reserved names, and avoid implied endorsement of modified versions. |
| Comic Shanns | 1.3.0 | [MIT](../public/licenses/Comic-Shanns.txt). Shannon Miwa, Jesus Gonzalez, Rodrigo Batista de Moraes, Fini Jastrow and Kyle Beechly. The [Excalidraw import](https://github.com/excalidraw/excalidraw/pull/8641) describes upstream glyph edits. |
| Excalifont | 1.000 | OFL 1.1. Excalidraw, derived from Virgil with modifications by Ján Filípek / DizajnDesign. Excalifont is an Excalidraw trademark. |
| Lilita One | 1.002 | OFL 1.1. Juan Montoreano. Preserve the reserved name restrictions for Lilita One. |
| Nunito | 3.602 | OFL 1.1. Nunito Project Authors. |
| Virgil | 001.001 | OFL 1.1. Your Own Font Foundry. |
| Xiaolai SC | 3.11 | OFL 1.1. LXGW. The Excalidraw source records its upstream CJK subset and spacing adjustments. |

<!-- markdownlint-enable MD013 -->

The [drawing OFL notice](../public/licenses/Excalidraw-fonts-OFL.txt)
preserves the family copyright statements and full license. Retain it
with redistributed font software, preserve the license for derivatives,
and respect reserved names and the restriction on selling fonts by themselves.

## Removed assets

- **Company logos.** Removed all 37 recolored marks from Simple Icons
  16.42.0. Its [disclaimer](https://github.com/simple-icons/simple-icons/blob/16.42.0/DISCLAIMER.md)
  distinguishes the collection's CC0 terms from individual rights. The
  previous distribution had no verified grant covering each mark and its
  recoloring. Targets uses initials and still supports user-saved logos.
- **Provider marks.** Removed all 11 PNGs introduced with
  [Settings model selection](https://github.com/x7n/offerbound/pull/58).
  The import does not identify their original releases or establish
  redistribution and recoloring rights. Provider names and generic
  Lucide braces remain in Settings.
- **Liberation Sans 1.05.** Excalidraw's WOFF2 carries Ascender's 2007
  copyright and Red Hat's Liberation trademark. The
  [Red Hat release](https://www.redhat.com/en/blog/liberation-fonts)
  describes the legacy GPL with exceptions. The package does not establish
  the lineage or license compliance of its converted WOFF2. Offerbound
  omits it from local static assets. Excalidraw uses system Helvetica or
  Arial for its legacy Helvetica family and identifies Liberation as a
  separate server export font. Offerbound disables Excalidraw export.
