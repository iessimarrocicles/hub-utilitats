# Muntatge dels videotutorials al servidor TITAN

Estat: **opció A feta** (desembre de 2026), per SSH en lloc d'un servei HTTP: vegeu [server/render/titan.ts](../server/render/titan.ts) i la secció «Render a TITAN» del README. Prova: el vídeo d'1:36 (5.773 fotogrames) va passar d'11 minuts en local a 55 segons amb 48 nuclis.

Opcions valorades el novembre de 2026 per a fer més ràpida la generació de vídeos.

## Punt de partida

- Ara tot es fa al PC local: i5-6500 (4 nuclis), GTX 1060 i 16 GB de RAM.
- Un vídeo de 2 minuts (7.166 fotogrames a 60 fps) tarda uns 25–30 minuts. El muntatge amb Remotion se'n porta uns 20.
- Remotion dibuixa amb el processador, no amb la targeta gràfica. Al codi ([server/tutorials/compose.ts](../server/tutorials/compose.ts)) la concurrència és `min(8, nuclis / 2)`, és a dir, 2 processos en aquest PC.

### TITAN

| Recurs | Detall |
|---|---|
| GPU | 3 × NVIDIA RTX PRO 6000 Blackwell, 96 GB cadascuna |
| CPU | AMD Threadripper PRO 9995WX, 96 nuclis / 192 fils |
| RAM | 498 GB DDR5 |
| Disc | RAID md0, 15 TB |
| Sistema | Ubuntu 26.04 LTS, Docker 29 + Compose, CUDA 13 |

## Què guanyaríem a cada pas

| Pas | Ara (PC) | Al TITAN | Val la pena? |
|---|---|---|---|
| 7. Muntatge (Remotion) | ~20 min | ~1–3 min (≈48 processos) | **Molt** |
| 8. Volum i compressió (ffmpeg) | 1–2 min | segons | Sí |
| 6. Intro i tancament (HyperFrames) | ~1 min | segons | Sí, de pas |
| 4. Veu local (Kokoro / F5-TTS) i alineació (faster-whisper) | lent, només CPU | segons, amb GPU; whisper més gran i precís | Sí, si es deixa ElevenLabs |
| 4. Veu ElevenLabs | núvol | igual | No canvia |
| 5. Gravació de la web | temps real | temps real | No |
| 2–3. Guió i prova (Claude) | núvol | igual | No canvia |

## Opció A: només el muntatge al TITAN (recomanada)

El PC continua fent el guió, la veu i la gravació, perquè la sessió de les webs i el Chrome amb què s'inicia sessió estan en local. Només el muntatge va al TITAN.

Flux:
1. El hub envia al TITAN la gravació lleugera (`captura-1440.mp4`, uns 35 MB), els àudios de cada escena i les dades del vídeo (JSON de la composició).
2. Al TITAN, un contenidor Docker amb Node, Remotion, Chrome i ffmpeg munta el vídeo amb uns 48 processos alhora.
3. El hub descarrega el MP4 i la miniatura, i continua com ara.

Feina:
1. **Servei de render al TITAN**: un contenidor amb un fitxer `compose` (p. ex. a `/srv/hub-render`) que exposa `POST /render`, el progrés i la descàrrega del resultat. Ha de tenir autenticació amb testimoni i límit de CPU (p. ex. 48 nuclis).
2. **Connexió privada** entre el PC i el TITAN, sense obrir ports a Internet: Tailscale, WireGuard o túnel SSH.
3. **Canvis al hub**:
   - Variables `HUB_RENDER_URL` i `HUB_RENDER_TOKEN` al `.env`.
   - Si estan posades, `renderTutorial` envia la feina al TITAN; si el TITAN no respon, ho fa en local com ara.
   - La concurrència local passa a ser configurable.

Avantatges: canvi xicotet, la manera de treballar no canvia i, si el TITAN no està disponible, tot continua funcionant.

## Opció B: tot el servidor del hub al TITAN

El PC només obri la pàgina del hub; el servidor (`server/index.ts`) i totes les eines van al TITAN en Docker.

Guanys extra: veu local i alineació amb GPU, i que altres companys puguen fer servir el hub.

Inconvenients:
- **Claude Code**: cal instal·lar-lo i iniciar-ne la sessió al servidor, amb subscripció o amb clau d'API.
- **Sessions de les webs** (ElevenLabs, Google…): s'inicien en un Chrome normal del PC i després s'han de pujar al servidor (`browser-session.json`).
- **Gravació des d'una altra xarxa**: algunes webs poden demanar verificació en veure la sessió des d'una altra adreça.
- **Clau d'ElevenLabs** i la resta del `.env` al servidor.
- **Seguretat**: el hub hauria d'estar darrere d'una xarxa privada o amb autenticació.

## Opcional: guió amb un model local

El TITAN ja serveix models amb vLLM. Es podria provar a fer el guió (passos 2–3) amb un model local que entenga imatges en lloc de Claude. Té més risc de qualitat, perquè el guió depén de llegir bé les captures, i caldria comparar-ho abans.

## Què cal per a començar l'opció A

1. Com es connecta aquest PC al TITAN (SSH, Tailscale, VPN…) i si s'hi pot fer `ssh` des d'ací.
2. Permís per a crear un contenidor nou i quants nuclis pot fer servir.
3. Carpeta del servidor on posar-lo (p. ex. `/srv/hub-render`).

Prova d'acceptació: muntar el tutorial d'ElevenLabs (projecte `2faffdf4`) al TITAN i comparar el temps i el resultat amb el muntatge local.
