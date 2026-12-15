# Third-Party Notices & Attributions

This tool (`screenshot-beautifier`) is part of DistriDash Tools and is built upon algorithms, UI architecture, CSS design tokens, and visual assets adapted from the following open-source projects:

---

## 1. ShotCandy (MIT License)

- **Copyright**: Copyright (c) 2026 Bilal Tahir
- **License**: MIT License
- **Adapted Components & Architecture**:
  - Confectionery Light & Cocoa Dark design token system (`--sc-*`), tactile elevation shadows, spring motion curves, and UI primitives (`tokens.css`, `studio.css`).
  - Deterministic scene schema, content-addressed SHA/Murmur hashing (`hashBytes`), magic-byte file ingestion/validation, pure Canvas 2D rendering architecture, inverse-homography perspective math, vector frame specifications, palette extraction, live offscreen thumbnail worker pipeline, Multi-Screen / Code / Post / App Store / Batch / Motion concepts, and `.shotcandy` single-file project portability.
  - Bundled sample screenshots (`public/samples/*`) and empty-state preview graphics (`public/empty/*`).

```text
MIT License

Copyright (c) 2026 Bilal Tahir

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 2. Screenshot Studio / Stage (Apache License 2.0)

- **Copyright**: Copyright 2025 Kartik Labhshetwar
- **License**: Apache License, Version 2.0
- **Adapted Components & Architecture**:
  - Left-Sidebar control workspace layout (`LeftEditPanel`, `SidebarLeft`, `EditorHeader`), circular interactive `TiltJoystick`, 3x3 snap alignment controls, categorized 3D Transform presets (`TransformsGallery`), Magic Dark Glow & Mesh gradient presets (`meshGradients`, `magicGradients`), OKLCH contrast-guarded Auto-Beautify recipes (`analyze`, `recipes`), 8 Image Enhance filter controls (`ImageEnhanceSection`), multi-mode Privacy Redaction styles (`blur | mosaic | frosted | box | solid`), optical shadow overlay patterns, hardware mockup frame specs, and multi-track keyframe animation presets.
  - Bundled fonts (`public/fonts/SFPRODISPLAY*.OTF`), optical shadow overlays, mesh textures, and hardware mockup frames/masks.

```text
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```
