# API

`Edge AI Surveillance API`, **23 de rute**. Documentație interactivă la
`http://localhost:8000/docs` cât timp serverul rulează.

Lista de mai jos e extrasă din schema OpenAPI, care e sursa autoritativă.
Numărarea prin `app.routes` **subnumără**: această versiune de FastAPI păstrează
routerele incluse ca obiecte `_IncludedRouter` în loc să le aplatizeze.

## Autentificare

| Metodă | Rută | Rol | Ce face |
|---|---|---|---|
| POST | `/api/auth/login` | public | întoarce token-ul de acces |
| GET | `/api/auth/me` | autentificat | identitatea contului |
| GET | `/api/auth/policy` | public | parametrii publici de autentificare |

Token: JWT. Parole: bcrypt. `hub_id` și rolul sunt în token și de acolo se
citesc la fiecare cerere.

## Persoane (whitelist)

| Metodă | Rută | Rol | Ce face |
|---|---|---|---|
| GET | `/api/whitelist/` | ADMIN | lista persoanelor din hub |
| POST | `/api/whitelist/` | ADMIN | înrolează o persoană |
| GET | `/api/whitelist/{doc_id}` | ADMIN | o persoană, cu istoricul ei |
| PUT | `/api/whitelist/{doc_id}` | ADMIN | actualizează rol și zone |
| DELETE | `/api/whitelist/{doc_id}` | ADMIN | șterge o persoană |

`POST /api/whitelist/` primește astăzi **vectorul direct**, nu o imagine. Ruta
de upload de imagine, care ar calcula vectorul pe server și ar arunca poza, e
un punct deschis al Fazei 3.

## Camere

| Metodă | Rută | Rol | Ce face |
|---|---|---|---|
| GET | `/api/cameras/` | autentificat | lista camerelor hub-ului |
| POST | `/api/cameras/` | ADMIN | înregistrează o cameră |
| GET | `/api/cameras/{camera_id}` | autentificat | o cameră |
| PUT | `/api/cameras/{camera_id}` | ADMIN | actualizează |
| DELETE | `/api/cameras/{camera_id}` | ADMIN | șterge |

`camera_id` nu poate fi redenumit prin PUT. Un update gol produce 400.
`source` poate fi golit la null. Camera unui alt hub produce **404, nu 403**.

Ștergerea e blocată cât timp o persoană are camera în `allowed_cameras`.
Aplicația afișează blocajul **înainte** de buton, cu lista persoanelor, fiecare
accesibilă la atingere.

## Jurnal

| Metodă | Rută | Rol | Ce face |
|---|---|---|---|
| GET | `/api/logs/` | autentificat | listare paginată și filtrabilă |
| POST | `/api/logs/` | ADMIN | creează un eveniment manual |
| GET | `/api/logs/filter-options` | autentificat | valorile care merită oferite în filtru |
| GET | `/api/logs/{doc_id}` | autentificat | un eveniment |
| GET | `/api/logs/{doc_id}/snapshot` | autentificat | octeții imaginii atașate |
| DELETE | `/api/logs/{doc_id}` | ADMIN | șterge un eveniment |
| DELETE | `/api/logs/` | ADMIN | ștergere în masă, ireversibilă |

Ordinea declarării contează: `/filter-options` trebuie să rămână **înaintea**
lui `/{doc_id}`, altfel textul `filter-options` ar fi interpretat ca un id.

`GET /api/logs/filter-options` întoarce camerele care apar **în jurnal**, nu
cele din registru. Astfel evenimentele unei camere șterse ulterior rămân
filtrabile.

Orice cont care se poate autentifica vede **tot** jurnalul hub-ului său
([decizia D6](05-decizii.md)). Evenimentul altui hub produce **404, nu 403** —
un 403 ar confirma că id-ul există, ceea ce e deja informație despre sistemul
altcuiva.

### Ștergerea în masă

`DELETE /api/logs/` cere obligatoriu `confirm=true`; fără el răspunde 400.

Parametri: `camera_id?`, `status?` (alias de `status_filter`), `before?` (dată
sau ISO-8601 complet).

Răspunde `PurgeResult`:

```json
{
  "deleted": 143,
  "with_snapshot": 12,
  "filters": { "camera_id": null, "status": null, "before": "2026-10-24" }
}
```

`with_snapshot` există pentru că **ștergerea rândului nu șterge fișierul JPEG**.
Un administrator care aplică o politică de retenție trebuie să nu creadă greșit
că au plecat și fotografiile.

Invariant documentat: filtrele sunt interpretate de același cod pe care îl
folosește listarea, deci listarea cu aceleași filtre previzualizează exact ce se
va șterge. Ecranul de retenție din aplicație exploatează asta.

## Detecție și simulare

| Metodă | Rută | Rol | Ce face |
|---|---|---|---|
| POST | `/api/detection/evaluate` | autentificat | clasifică o față detectată (fail-loud) |
| POST | `/api/simulation/detection` | ADMIN | generează un eveniment simulat |

`POST /api/simulation/detection` răspunde **201, nu 200**.

`DetectionResult` întoarce deliberat `score` și `threshold`. Fără ele o alertă
nu poate fi diagnosticată — „nu a fost recunoscut" față de „a fost recunoscut la
0.48, sub pragul de 0.5" — iar calibrarea pragului din Faza 3 ar fi oarbă.

`log_id` lipsește doar când nici scrierea în jurnal nu a reușit. În acel caz
alerta a fost totuși ridicată: o bază de date indisponibilă nu are voie să
transforme o alertă în excepție.

## Ce nu se expune, și ce s-a deschis deliberat

**`snapshot_path` nu apare în niciun răspuns.** `LogEntity.from_row(row)` este
singura conversie permisă spre client, și ea elimină câmpul, derivând
`has_snapshot: bool` din el. Calea numește o locație pe discul hub-ului, iar
niciun client nu are ce face cu ea.

Toate cele trei rute care întorceau rândul brut au fost reparate (24 noiembrie
2026). Patru teste afirmă că **câmpul e absent**, nu că valoarea e nulă: o
garanție care ține doar cât timp o coloană se întâmplă să fie goală nu e o
garanție.

**`snapshot_expires_at` se expune, din 30 noiembrie 2026.** Decizia s-a
inversat, și motivul contează: D5 păstrează fotografia unei persoane
identificate, iar perioada de retenție e singurul lucru care face asta
acceptabil. „Cât timp e ținută imaginea mea?" e întrebarea pe care o are
persoana vizată, deci aplicația trebuie să poată răspunde. Nu numește niciun
fișier.

Nu se derivă în client din `status`, fiindcă valoarea stocată e **promisiunea
făcută la captură**. Un client care ar aplica tabelul de politică de azi ar
scrie 7 zile pentru o fotografie luată sub o promisiune de 24 de ore — exact
eroarea pe care termenul stocat pe rând o previne.

Perechea `(has_snapshot, snapshot_expires_at)` descrie **trei** stări, nu două:

| `has_snapshot` | `snapshot_expires_at` | Înseamnă |
|---|---|---|
| `false` | `null` | nu există fotografie |
| `true` | instant | persoană identificată, ceas scurt |
| `true` | `null` | persoană neidentificată, **fără expirare automată** |

A treia citită ca „fără fotografie" ar ascunde exact imaginile care sunt
singura dovadă a cine a fost acolo.

### `GET /api/logs/{doc_id}/snapshot`

Singura cale pe care o față iese din hub. Întoarce `image/jpeg` sau
`image/png`.

**Nu are o regulă proprie de acces.** Refolosește verificarea evenimentului,
deci orice cont autentificat citește orice fotografie a hub-ului său — și,
după [D6](05-decizii.md), asta include fețele persoanelor înrolate, nu doar ale
străinilor.

Absența unei a doua reguli nu e lene, e exact ce a făcut D6 să funcționeze:
când regula jurnalului s-a lărgit, politica fotografiilor a urmat **fără să fie
editată**. O regulă separată, mai strictă, scrisă pentru imagini, ar fi
supraviețuit schimbării și ar fi continuat să ascundă în silență pozele pe care
jurnalul le arăta deja.

Trei gărzi, fiecare pentru alt mod de a greși:

1. **Verificarea de acces rulează înaintea atingerii discului.** În ordinea
   inversă, timpul de răspuns ar diferi între „nu există" și „e al altui hub",
   ceea ce e un oracol de existență pentru id-urile altui hub.
2. **Garda de cale**, identică cu cea a măturătorului. `snapshot_path` ajunge
   în baza de date ca șir, prin HTTP, deci fără ea ruta e un **cititor de
   fișiere arbitrare** pornit din corpul unei cereri — imaginea în oglindă a
   riscului de ștergere. O cale care nu se rezolvă în directorul de snapshot-uri
   răspunde **500, nu 404**: un 404 s-ar citi ca „nu e nicio poză aici" și ar
   ascunde singurul simptom al unei valori de traversare stocate.
3. **Listă albă de formate.** Containerea nu e suficientă: baza de date sau un
   log căzute în directorul de snapshot-uri ar fi altfel citibile printr-o rută
   de imagine.

Răspunsul e marcat `Cache-Control: no-store`. O față rămasă în cache-ul de disc
al browserului supraviețuiește termenului de retenție pe care hub-ul l-a
promis, iar pe un laptop partajat ar fi vizibilă următorului cont autentificat.

`Content-Disposition` poartă **id-ul evenimentului**, nu numele fișierului de pe
disc: Starlette ar pune altfel numele real, redivulgând o parte din calea pe
care API-ul o reține deliberat.

Un 404 are două cauze pe care clientul trebuie să le trateze amândouă: nu
există fotografie, sau măturătorul a șters fișierul între încărcarea
evenimentului și cererea imaginii.
