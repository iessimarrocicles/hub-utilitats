# Hub d'utilitats

Hub personal d'eines per a la feina. Funciona en local i guarda les dades al navegador (localStorage). Encara no hi ha base de dades.

## Arrancar

```bash
npm install
npm start
```

`npm start` arranca la interfície (<http://localhost:5173>) i el servidor local de vídeo (<http://localhost:8787>) alhora.

| Ordre | Què fa |
| --- | --- |
| `npm start` | Interfície i servidor local |
| `npm run dev` | Només la interfície |
| `npm run server` | Només el servidor local |
| `npm test` | Tests (Vitest) |
| `npm run build` | Comprova els tipus de la web i del servidor i genera `dist/` |

## Utilitats

### Edició de reels

**Editor automàtic.** Necessita el servidor local.

1. Puja dos o tres reels que t'agraden i prem «Estudiar l'estil». Claude Code mira els fotogrames i proposa lletres, colors, subtítols i ritme. Pots aplicar-ho a la fitxa de marca, mantenint o no els teus colors.
2. Puja el teu vídeo en brut. Whisper el transcriu paraula per paraula i Claude Code decideix què es queda, què sobra i per què, els subtítols i el ganxo.
3. Revisa la previsualització. Pots recuperar o llevar trams, ajustar-ne els segons, editar subtítols i la paraula destacada, canviar el ganxo, o tornar a editar amb indicacions noves.
4. Genera el vídeo final: 1080×1920, 30 fps, H.264, −14 LUFS, sense metadades de localització. També genera una còpia neta sense textos ni logo, per a la skill efectos-reels.

**Amb prompts.** Cabina de control per al flux de la guia: fitxa de marca (`marca.md`), skills, els 29 efectes i prompts per a enganxar a Claude Code.

### Videotutorials

Dona una adreça web i obtín un videotutorial en castellà. Necessita el servidor local.

1. **Anàlisi i guió.** Playwright obri la pàgina, en llig els elements interactius i fa captures numerades. Claude Code les mira i escriu el guió per capítols i escenes: narració, accions, element destacat i bafarada. Després el prova a la pàgina real i, si un pas falla, el corregeix.
2. **Revisió.** Edites la narració, l’ordre, les bafarades i els motion graphics de cada escena.
3. **Generació.** Tries plantilla, format (16:9 1080p, 4K o 9:16) i com es fa la veu:
   - **Kokoro** (local, processador): ràpida i gratis, tres veus en castellà.
   - **F5-TTS** (local, targeta gràfica): clona la teua veu a partir d’una mostra de 10-15 s.
   - **ElevenLabs** (núvol): la millor qualitat, gasta crèdits.
4. **Vídeo.** Primer la veu; després el navegador grava cada escena al ritme de la veu a 3840×2160; Remotion ho munta amb zoom automàtic, cursor suau, ressaltats, subtítols i barra de capítols; HyperFrames fa la intro i el tancament; ffmpeg deixa el volum a −16 LUFS i afegeix els capítols. També genera SRT, VTT i miniatura.

Si només canvies la plantilla o els graphics, la gravació es reaprofita. Amb el guió gravat una vegada, la previsualització en directe ensenya els canvis sense renderitzar.

Requisits addicionals (a més dels de baix):

```bash
npx playwright install chromium chromium-headless-shell   # el «headless shell» fa el render fins a 5 vegades més ràpid
python -m venv .venv
.venv\Scripts\pip install kokoro-onnx soundfile faster-whisper "av<19"   # av 19 trenca faster-whisper 1.2.1
# Kokoro: kokoro-v1.0.onnx i voices-v1.0.bin (github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0) a workspace/models/kokoro/
# F5-TTS (opcional, GPU NVIDIA):
.venv\Scripts\pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu126
.venv\Scripts\pip install f5-tts
# Model en castellà (jpgallegoar/F5-Spanish, CC BY-NC 4.0: només ús no comercial) a workspace/models/f5-spanish/
# HyperFrames (opcional, per a la intro i el tancament): npm install -g hyperframes
```

| Variable | Per defecte | Per a què |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | buida | Clau d’ElevenLabs, al fitxer `.env` (fora de git) |
| `HUB_ELEVENLABS_MODEL` | `eleven_multilingual_v2` | Model d’ElevenLabs |
| `HUB_TTS_PYTHON` | `.venv` | Python amb Kokoro, Whisper i F5-TTS |
| `HUB_KOKORO_THREADS` | `4` | Fils de Kokoro: en CPU híbrides, pocs fils van més ràpid |
| `HUB_ALIGN_MODEL` | `small` | Model de Whisper per al temps de cada paraula |
| `HUB_BROWSER_PATH` | Chromium de Playwright | Navegador per a gravar i renderitzar |

Remotion és gratuït per a particulars i empreses de fins a 3 persones. Per a ús institucional pot caldre una llicència d’empresa: <https://remotion.dev/license>.

### Vídeos des d’un prompt

Explica de què vols el vídeo i Claude el munta amb motion graphics (text animat, icones, esquemes i xifres), en castellà. Necessita el servidor local. Té tres passos, i cadascun es valida abans del següent:

1. **Guió.** Claude escriu les escenes: què es diu (narració) i què es veu. Les edites, reordenes, afegeixes o lleves, o fas que el reescriga amb un prompt nou.
2. **Escenes.** Claude tria per a cada escena un disseny del catàleg (títol, idea clau, llista, xifra, comparació, passos, cita, graella d’icones, gràfic de barres o línia de temps) i n’escriu els textos; es genera la veu. Cada escena es veu animada i amb veu al moment. Pots editar-ne el disseny i els textos, demanar-li canvis a Claude amb una frase («fes-ho amb passos», «menys text») o aprovar-la.
3. **Vídeo.** Remotion el renderitza amb la plantilla d’estil triada (les mateixes dels videotutorials), la veu, els subtítols i una barra de progrés; ffmpeg deixa el volum a −16 LUFS. També genera SRT, VTT i miniatura.

La veu fa servir els mateixos motors que els videotutorials (Kokoro, F5-TTS, ElevenLabs o VoiceStudio) i només es refà la de les escenes que canvien. Els fitxers viuen a `workspace/explainers/<id>/`.

### Biblioteca de clips de TITAN

Els vídeos des d’un prompt es munten sobretot amb vídeo real, i la biblioteca del servidor TITAN té prioritat sobre la resta de fonts.

- El catàleg (`catalogo.sqlite`) es llig per SSH amb «Sincronitzar», a la Biblioteca de clips. Les miniatures es copien totes alhora i cada vídeo només quan una escena el fa servir (a `workspace/clips/media/titan/`).
- Els clips de TITAN es gestionen al servidor: des del hub només es fan servir. Els crèdits surten de la font de cada clip; els propis no en porten.
- Cal accés SSH sense contrasenya: una clau pròpia (`~/.ssh/id_ed25519_titan`) i un àlies `titan` a `~/.ssh/config`, amb la clau pública a `~/.ssh/authorized_keys` del servidor.

| Variable | Per defecte | Per a què |
| --- | --- | --- |
| `HUB_TITAN_SSH` | `titan` | Host o àlies SSH del servidor |
| `HUB_TITAN_CLIPS_DIR` | `/home/titan/biblioteca-clips` | Carpeta de la biblioteca al servidor |
| `HUB_TITAN_CLIPS` | activada | `0` per a desactivar-la |
| `HUB_TITAN_BOOST` | `0.1` | Quant passen per davant els clips de TITAN en la cerca |
| `HUB_EXPLAINER_CLIP_RATIO` | `0.5` | Part mínima de les escenes que han de ser vídeo real |

### Render a TITAN

Si TITAN respon per SSH, el render dels videotutorials i dels vídeos des d’un prompt es fa allà; si no hi és o falla, es fa en aquest ordinador com sempre. Un vídeo d’1:36 passa d’11 minuts a menys d’1.

- La primera vegada el hub construeix al servidor la imatge Docker `hub-render` (Node, Remotion i Chrome; [server/render/docker/](server/render/docker/)) i hi puja el paquet de la composició. Tot queda a `~/hub-render` del servidor.
- Els àudios, les captures i els clips no es copien: el contenidor els llig del hub per un túnel SSH invers que només deixa passar lectures de `/files/`.
- El volum, els subtítols i la miniatura es fan en local, com abans.

| Variable | Per defecte | Per a què |
| --- | --- | --- |
| `HUB_TITAN_RENDER` | activat | `0` per a renderitzar sempre en local |
| `HUB_TITAN_RENDER_CORES` | `48` | Nuclis que pot fer servir el render al servidor |

## Requisits del servidor local

- Node 24 o posterior. Executa el TypeScript de `server/` sense compilar.
- ffmpeg i ffprobe al PATH, amb libass i zimg. La compilació «full» de gyan.dev les porta.
- Python amb Whisper: `pip install openai-whisper`. La primera transcripció descarrega el model (~460 MB).
- Claude Code instal·lat i amb sessió iniciada. Les crides usen el teu pla, aïllades de connectors i configuració perquè consumisquen poc.

Variables opcionals:

| Variable | Per defecte | Per a què |
| --- | --- | --- |
| `HUB_PORT` | `8787` | Port del servidor |
| `HUB_WORKSPACE` | `./workspace` | On es guarden els vídeos |
| `HUB_WHISPER_MODEL` | `small` | `base` va més ràpid i `medium` encerta més |
| `HUB_CLAUDE_MODEL` | el teu | Model de Claude Code |
| `HUB_PYTHON` | `python` | Intèrpret de Python (reels) |

Els vídeos i fitxers de treball viuen a `workspace/`, fora de git. El servidor només escolta a `127.0.0.1`.

La versió publicada a GitHub Pages també pot parlar amb el servidor local si el tens en marxa. Sense servidor, l'editor automàtic explica com arrancar-lo.

## Afegir una utilitat

1. Crea `src/utilities/<id>/` amb les seues pàgines.
2. Registra-la a `src/utilities/registry.ts`.
3. Afig la ruta a `src/App.tsx`.

## Dades

Totes les claus de localStorage comencen per `hub.`. Des de la barra lateral pots fer i restaurar una còpia en JSON. La capa `src/lib/storage.ts` (interfície `Repository`) és el punt on es connectarà Supabase més endavant.

## Nota per a Windows

`npm test` passa per `scripts/vitest.mjs`, que posa la lletra de la unitat en majúscula. Sense això, des d'alguns terminals Vitest carrega mòduls duplicats i tots els tests fallen amb «Cannot read properties of undefined (reading 'config')».
