# Third-party notices

## Code included in this project's source

- `src/vendor/chimera-visual/` — CHIMERA's 2D anatomy renderer (profile geometry, palette,
  drawing primitives), as carried in chimera-kit's `site/lib/chimera-visual` (commit
  `852eeddd235e0f7ec777653053bfb6f9a06a9de5`). Copyright (c) 2026 Jameson Hodge, MIT License;
  the full license is in `src/vendor/chimera-visual/vendor/LICENSE`.
- `src/engine/anatomy/humanTract.ts` — a TypeScript port of CHIMERA's
  `crates/chimera/src/anatomy/human.rs` and `geom.rs` (chimera-kit v0.1.0). Copyright (c) 2026
  Jameson Hodge, MIT License (same license file).
- `src/lang/korean/hangul.ts` — a TypeScript port of CHIMERA's Korean front end,
  `crates/chimera/src/phonetics/korean.rs` (jamesondh/chimera-vocal-synth, commit `f462be2`), and
  `scripts/verify-korean.mjs` carries test cases from its `crates/chimera/tests/syllables.rs`.
  Copyright (c) 2026 Jameson Hodge, MIT License (same license file).

## chimera-kit package (npm dependency)

Installed from npm (not stored in this repository); the build output (`dist/`) contains its
compiled engine and dictionary. chimera-kit is MIT licensed
(https://github.com/gwendall/chimera-kit, see `node_modules/chimera-kit/LICENSE`) and contains
compiled code and data from the projects below.

## CHIMERA

The engine in `chimera.wasm` is compiled from
[CHIMERA](https://github.com/jamesondh/chimera-vocal-synth), MIT licensed. Its copyright notice
and license are in chimera-kit's `LICENSE` (and, for this repository, in
`src/vendor/chimera-visual/vendor/LICENSE`).

## CMU Pronouncing Dictionary

`cmudict.txt.gz` is the CMU Pronouncing Dictionary, under this license:

> Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.
>
> Redistribution and use in source and binary forms, with or without
> modification, are permitted provided that the following conditions
> are met:
>
> 1. Redistributions of source code must retain the above copyright
>    notice, this list of conditions and the following disclaimer.
>    The contents of this file are deemed to be source code.
>
> 2. Redistributions in binary form must reproduce the above copyright
>    notice, this list of conditions and the following disclaimer in
>    the documentation and/or other materials provided with the
>    distribution.
>
> This work was supported in part by funding from the Defense Advanced
> Research Projects Agency, the Office of Naval Research and the National
> Science Foundation of the United States of America, and by member
> companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
> the contributions of many volunteers to the expansion and improvement of
> this dictionary.
>
> THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
> ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
> THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
> PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
> NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
> SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
> LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
> DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
> THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
> (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
> OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
