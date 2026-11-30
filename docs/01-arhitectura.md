# Arhitectura

## Cele trei straturi

Backendul FastAPI respectă strict separarea pe straturi. Fiecare strat vorbește
doar cu cel de dedesubt.

```
backend/app/
  routers/        HTTP: rute, coduri de stare, validare de intrare
  services/       logica de business, integrarea AI
  repositories/   accesul la date, SQL
  schemas/        DTO-uri Pydantic, vocabularul domeniului
  config/         baza de date, migrările, securitatea
  dependencies/   injecția de dependențe FastAPI (autentificare, roluri)
```

Motivul pentru care separarea e strictă și nu doar sugerată: în Faza 3 bucla de
supraveghere de pe Raspberry Pi va scrie în jurnal **în proces**, apelând direct
stratul de servicii, fără să treacă prin HTTP. Un serviciu care aruncă
`HTTPException` e inutilizabil din bucla aceea, fiindcă nu există nimeni care să
transforme excepția într-un răspuns.

`DetectionService` respectă deja regula asta: nu aruncă niciodată
`HTTPException`. Serviciile pentru utilizatori, camere și jurnal încă o încalcă,
și e înregistrat ca [punct deschis C6](10-puncte-deschise.md).

### Unde intră Cython și C++

Python pur rămâne pentru tot ce e limitat de I/O: rutarea HTTP, interogările
SQL, serializarea. Codul C/C++ apelat prin Cython e izolat strict la operațiile
limitate de CPU, invocate din stratul de servicii. Granița aceasta e cerută de
metodologie: dacă optimizarea s-ar întinde peste cod de I/O, măsurătorile nu ar
mai spune nimic despre inferență.

`backend/app/services/matching.py` este baseline-ul în Python pur pentru
similaritatea cosinus și e marcat explicit **do not optimize** — el este punctul
de comparație al Fazei 4.

## Multi-tenant: `hub_id`

Fiecare Raspberry Pi este un *hub* cu un `hub_id` propriu (de exemplu
`HUB_001`). Mai mulți proprietari independenți pot folosi aceeași aplicație și
aceeași bază de date cu izolare completă a datelor.

Regula care face izolarea reală: **`hub_id` se citește întotdeauna din token-ul
JWT, niciodată din cererea clientului.** Un client care trimite un alt `hub_id`
în corpul cererii este ignorat, nu respins — câmpul pur și simplu nu e citit.

`LogCreate.hub_id` are valoarea implicită `"HUB_001"`, dar aceea există doar
pentru apelantul din proces (bucla de pe Pi). Ruta HTTP o suprascrie
necondiționat.

O consecință a izolării, contraintuitivă dar deliberată: cererea unei resurse
care aparține altui hub întoarce **404, nu 403**. Un 403 ar confirma că
resursa există, ceea ce e deja o scurgere de informație.

## Multi-cameră: `camera_id` și `allowed_cameras`

Un hub administrează mai multe fluxuri video: USB (UVC), CSI (cablu bandă) sau
RTSP (cameră IP). Fiecare cameră e înregistrată în tabela `cameras` cu un
`camera_id` unic în hub.

Permisiunile sunt granulare per cameră: fiecare persoană are
`allowed_cameras`, lista zonelor în care e **așteptată**. Nu e o listă de
permisiuni de acces, fiindcă sistemul nu controlează o ușă (vezi
[decizia D3](05-decizii.md)). E o descriere a normalității: o persoană
cunoscută văzută în altă zonă produce `UNEXPECTED_ZONE`, care este un semnal de
supraveghere valid, nu o eroare.

`camera_id` este **imutabil** după creare. Motivul: evenimentele din jurnal îl
referă textual, iar o redenumire ar rupe legătura cu istoricul. Formularul din
aplicație îl afișează ca needitabil și spune de ce.

Identificatorul `new` este **rezervat**: ruta `/camera/new` din frontend
duce la formularul de înregistrare, deci o cameră cu acest id ar fi permanent
inaccesibilă.

## RBAC: trei niveluri

| Rol | Acces fizic | Acces în aplicație | Ce poate face |
|---|---|---|---|
| `ADMIN` | da | da | control complet: înrolează fețe, atribuie zone, promovează conturi, vede tot jurnalul, șterge evenimente |
| `APP_USER` | da | da | vede **tot jurnalul hub-ului**, cu fotografii; nu modifică nimic |
| `PHYSICAL_ONLY` | da | **nu** | fața e în whitelist, dar nu se poate autentica (`has_app_access = False`) |

Rolurile diferă prin ce pot **schimba**, nu prin ce pot citi
([decizia D6](05-decizii.md)). Regula anterioară — `APP_USER` vede doar
evenimentele care îl numesc — făcea invizibile exact evenimentele `INTRUDER`,
fiindcă un intrus e prin definiție neidentificat și rândul lui nu numește
nimeni.

Restricția care **rămâne** e cea între hub-uri, și e independentă de cea pe
persoană: `hub_id` vine din token la fiecare apel. Ea ajunge și la `total`, nu
doar la rândurile returnate — dacă ar filtra doar rândurile, prima pagină ar
arăta corect dar ar minți despre câte pagini există.

Gărzile se aplică în **două locuri**, nu într-unul: la nivel de rută
(`app/*/\_layout.tsx` în frontend, dependențe FastAPI în backend) **și** în
ecran. Motivul e concret: pe web un `APP_USER` poate scrie `/people` direct în
bara de adrese. Fără garda din ecran, componenta se monta, hook-urile porneau
cererile, iar utilizatorul vedea un ecran gol cu o eroare de încărcare — ceea ce
se citește ca aplicație defectă, nu ca permisiune lipsă.

## Fluxul unei detecții

```
Bucla de pe Pi (24/7)
  |
  |-- poartă de mișcare (diferență de cadre pe gri, 2-5 ms)
  |-- detecție de față doar pe cadrele cu mișcare
  |-- embedding doar pe cadrul cu frame_quality maxim per persoană urmărită
  |
  v
DetectionService.evaluate(DetectionRequest, hub_id)
  |
  |-- camera e înregistrată?      nu -> CAMERA_UNKNOWN   (FAULT)
  |-- camera e activă?            nu -> CAMERA_DISABLED  (FAULT)
  |-- există cineva înrolat?      nu -> EMPTY_WHITELIST   (ALERT)
  |-- potrivire în cache?         nu -> INTRUDER          (ALERT)
  |-- e în zona așteptată?        nu -> UNEXPECTED_ZONE   (ALERT)
  |                               da -> KNOWN             (KNOWN)
  v
scrie în jurnal + aplică politica foto (D2/D5) + ridică alerta
```

Ordinea verificărilor nu e arbitrară: o cameră necunoscută sau dezactivată e
clasificată **înainte** de orice comparație, deci nu se consumă CPU degeaba.
Pe Pi, unde bucla rulează continuu, asta contează.

Verificarea potrivirii se face împotriva unui **cache de whitelist în RAM**, nu
prin interogarea bazei la fiecare cadru.
