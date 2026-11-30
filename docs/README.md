# Documentația proiectului

Sistem de supraveghere și alertare cu recunoaștere facială, rulat integral
local pe **Raspberry Pi 4 Model B rev 1.2, 4 GB RAM** (cod de revizie
`c03112`, BCM2711, 4 × Cortex-A72 @ 1.5 GHz). Contribuția științifică este
optimizarea inferenței pe ARM cu C/C++ și intrinseci NEON.

Starea la **30 noiembrie 2026**: Faza 1 terminată, Faza 2 la ~95%, Faza 3 doar
ca spike pe laptop, Faza 4 neîncepută. **Placa a fost cumpărată și configurată
pe 30 noiembrie 2026** (Raspberry Pi OS Lite 64-bit, headless prin SSH); încă
nu rulează nimic din proiect pe ea. Termen de predare: iulie 2027.

## Cum se citește

| Document | Ce conține |
|---|---|
| [01-arhitectura.md](01-arhitectura.md) | straturile, multi-tenant, RBAC, fluxul unei detecții |
| [02-model-de-date.md](02-model-de-date.md) | tabele, migrări, invarianții jurnalului |
| [03-api.md](03-api.md) | cele 22 de rute, contracte, coduri de eroare |
| [04-frontend.md](04-frontend.md) | ecrane, stratul de date, gărzile de rol |
| [05-decizii.md](05-decizii.md) | D1-D5, fiecare cu motivul și alternativa respinsă |
| [06-securitate-si-gdpr.md](06-securitate-si-gdpr.md) | autentificare, minimizarea datelor, retenție |
| [07-pipeline-ai.md](07-pipeline-ai.md) | rezultatele spike-ului, arhitectura în trei etape |
| [08-optimizare-faza4.md](08-optimizare-faza4.md) | metodologia, bibliografia verificată, ordinea măsurătorilor |
| [09-dezvoltare.md](09-dezvoltare.md) | cum se rulează, se testează, ce se strică des |
| [10-puncte-deschise.md](10-puncte-deschise.md) | decizii în așteptare, măsurători lipsă, limitări acceptate |

## Relația cu `CONTEXT_PROIECT_LICENTA.md`

Sunt două documente cu roluri diferite, iar confuzia dintre ele ar duce la
divergență, adică la două descrieri ale aceluiași sistem care nu mai sunt de
acord.

**`docs/`** este referința structurată: descrie sistemul **cum este acum**.
Organizată pe subiecte. Când o afirmație de aici devine falsă, se corectează
pe loc. Din ea se scriu capitolele lucrării.

**`CONTEXT_PROIECT_LICENTA.md`** din rădăcina repo-ului este jurnalul de lucru:
cronologic, cu deciziile în ordinea în care au fost luate, cu ce s-a încercat
și a eșuat, cu notițele de sesiune. Nu se rescrie istoria din el.

Regula practică: dacă o informație răspunde la *„cum funcționează?"* locul ei e
în `docs/`. Dacă răspunde la *„de ce am ajuns aici?"* sau *„ce am încercat?"*,
locul ei e în jurnal.

## Diagrame

`docs/diagrams/` conține diagrama de cazuri de utilizare (PDF și SVG) și pagina
HTML de prezentare.

## Starea pe faze

| Fază | Stare | Verificabil prin |
|---|---|---|
| 1. Backend și bază de date | terminată | 130 de teste automate trec |
| 2. Frontend Expo | ~95% | `npx tsc --noEmit` curat, `npx expo export -p web` construiește |
| 3. Baseline AI și hardware | ~15%, doar spike pe laptop | `spike/face_live.py` rulează end-to-end |
| 4. Optimizare hardware | 0% | — |

Ce lipsește din Faza 2 depinde de Faza 3: afișarea fotografiei și înrolarea
feței. Vezi [10-puncte-deschise.md](10-puncte-deschise.md).
