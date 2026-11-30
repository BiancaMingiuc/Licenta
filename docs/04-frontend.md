# Frontend

React Native cu Expo și TypeScript. Rulează pe iPhone (Expo Go), Android și
browser (React Native Web) **din același cod**, ceea ce e cerința demonstrației.

Rutare: `expo-router` (rutare pe bază de fișiere). UI: React Native Paper cu
temă Material 3. Stocarea token-ului: `expo-secure-store` pe telefon,
`localStorage` pe web.

## Ecrane

| Zonă | Fișiere | Ce face |
|---|---|---|
| Autentificare | `app/login.tsx` | login cu rol |
| Jurnal | `app/(tabs)/journal.tsx` | listare cu filtre și paginare |
| Detaliu eveniment | `app/event/[id].tsx` | un eveniment, cu ștergere |
| Persoane | `app/(tabs)/people.tsx`, `app/person/` | listă, detaliu, înrolare, editare rol și zone |
| Camere | `app/(tabs)/cameras.tsx`, `app/camera/`, `src/cameras/` | CRUD complet, număr de persoane așteptate per zonă, ultimele 5 evenimente |
| Retenția jurnalului | `app/cleanup/`, `src/journal/useCleanup.ts` | ștergere în masă cu previzualizare numărată de server |
| Profil | `app/(tabs)/profile.tsx` | identitatea contului, adresa hub-ului |

Rămas, și dependent de Faza 3: înrolarea feței din poză (cere modelul și o
rută de upload). Independent: build-ul APK propriu-zis și filtrul „toate
alertele" dintr-o apăsare, care cere `status` repetabil în interogare, tradus
în `IN (?,?,?)`.

## Afișarea fotografiei

`src/journal/useEvent.ts` -> `useEventSnapshot`, randat de componenta
`EventSnapshot` din `app/event/[id].tsx`.

**De ce nu se dă URL-ul direct lui `<Image>`.** Ruta cere token în header, iar
`<Image source={{ uri }}>` nu trimite headere de autentificare. Scris naiv,
rezultatul e o cerere neautentificată, un 401, și o casetă goală fără eroare
nicăieri. Imaginea se ia deci cu `fetch` plus header
(`requestImageDataUri` în `src/api/client.ts`).

**De ce data URI și nu `URL.createObjectURL`.** React Native nu implementează
blob URL-uri. Varianta cu object URL merge pe web și produce o imagine ruptă pe
telefon — adică eșuează abia după instalarea APK-ului. `FileReader.readAsDataURL`
există pe ambele, deci o singură cale de cod în loc de o ramură per platformă,
testată vreodată doar pe una. Costul e inflația base64 de ~33%, irelevantă pe un
decupaj de față de zeci de kilobytes.

Trei abateri deliberate de la implicitele TanStack Query, toate pentru că
interogarea ține date biometrice:

- `gcTime` de un minut în loc de cinci — fața părăsește memoria curând după
  ecran, nu de patru ori mai târziu.
- `refetchOnWindowFocus` dezactivat — octeții nu se pot schimba: hub-ul nu
  rescrie niciodată o fotografie, doar o șterge.
- ștergerea unui eveniment face `removeQueries` **și** pe cheia imaginii. Lăsată
  în cache, ar fi o imagine biometrică a unui rând care nu mai există.

Cadrul are înălțime fixă: unul care s-ar redimensiona la sosirea imaginii ar
muta butonul de ștergere sub degetul cititorului. `resizeMode` e `contain`,
niciodată `cover` — un decupaj de față e dovadă, iar `cover` ar tăia din el ca
să umple cadrul.

Un 404 e tratat separat de o eroare de transport, fiindcă e un rezultat real:
măturătorul poate șterge fișierul între încărcarea evenimentului și cererea
imaginii.

### Defectul reparat pe drum

`describePhotoPolicy` descria încă **D2**: scria utilizatorului că fotografia
unei persoane identificate e „aruncată chiar și când bucla o furnizează".
Backendul încetase să facă promisiunea asta la D5. Ecranul afirma o garanție de
confidențialitate pe care sistemul nu o mai oferea — cel mai rău fel de text de
interfață greșit.

Acum explicația se derivă din perechea `(has_snapshot, snapshot_expires_at)`,
nu din `status`, deci nu poate devia de la politica pe care backendul o aplică
efectiv. Cele trei stări se citesc distinct: fără fotografie, fotografie pe ceas
scurt (cu termenul afișat), fotografie fără expirare automată.

`formatRetentionDeadline` din `src/journal/format.ts` raportează separat cazul
**depășit**. Nimic nu rulează măturătorul periodic (C7), deci un termen trecut cu
fotografia încă prezentă înseamnă că nu a rulat nimic. Randat ca „ștearsă", ar
afirma o ștergere care nu a avut loc, exact pe promisiunea care face păstrarea
acceptabilă.

## Adresa hub-ului, alesă la rulare

`src/api/serverAddress.ts` plus `src/api/ServerAddressCard.tsx`.

Problema: `EXPO_PUBLIC_API_URL` e **inlinat la build**. Pe laptop e invizibil,
fiindcă backendul e pe aceeași mașină. Într-un APK instalat înseamnă că adresa
Raspberry Pi-ului e încastrată în binar — routerul dă Pi-ului alt lease, sau
demonstrația se ține pe altă rețea, și singura reparație e rebuild plus
reinstalare. Pentru o demonstrație de licență e un punct unic de eșec pe un
detaliu care nu depinde de tine.

Valoarea stocată **învinge** implicitul de build, care rămâne fallback pe
laptop, unde e corect și scutește tastarea.

Cardul e editabil **înainte de autentificare**, pe ecranul de login. O adresă
greșită face login-ul imposibil, deci un ecran de setări accesibil doar după
autentificare ar fi inaccesibil exact când e nevoie de el.

Trei detalii care sunt corectitudine:

**Adresa se încarcă înaintea token-ului**, în efectul de pornire din
`AuthContext`. Următorul lucru pe care îl face efectul e `/api/auth/me`, deci
citită după, prima cerere a fiecărei porniri la rece ar pleca spre gazda greșită
și sesiunea ar părea expirată.

**Schimbarea adresei golește cache-ul și închide sesiunea.** Persoanele,
camerele și evenimentele din memorie aparțin hub-ului cu care se vorbea; pe un
sistem multi-tenant, afișarea jurnalului unui hub sub adresa altuia e cea mai
gravă confuzie posibilă. Iar token-ul a fost emis și semnat de serverul
precedent: trimis altuia, divulgă o credențială valabilă unei gazde care nu a
emis-o niciodată.

**Valoarea normalizată se arată înapoi utilizatorului.** O adresă tastată fără
port primește `:8000`, una fără schemă primește `http://`, slash-ul final se
taie. Stocat în silență, altceva decât ce s-a tastat e fix mecanismul prin care
cineva depanează o valoare pe care nu o poate vedea — „am scris adresa corectă
și tot nu merge", cu portul lipsă invizibil.

Portul implicit se adaugă **doar** când utilizatorul nu a scris nici schema. O
schemă scrisă explicit e o alegere deliberată (un hub publicat pe 80 în spatele
unui reverse proxy), și nu se suprascrie.

## Configurația de build (`app.json`)

JSON nu suportă comentarii, deci motivele stau aici.

| Câmp | De ce |
|---|---|
| `android.package`, `ios.bundleIdentifier` | fără identificator de pachet, build-ul Android nu pornește deloc. `com.edgeai.surveillance` — se poate schimba acum, nu după prima instalare |
| `plugins: expo-image-picker` | pachetul era **instalat dar neînregistrat**. Pe web și în Expo Go merge, fiindcă permisiunile vin de la gazdă; într-un APK construit manifestul nu declară accesul la galerie și selectorul cade silențios |
| `expo-build-properties: usesCleartextTraffic` | **cel mai important.** Android 9+ blochează HTTP necriptat în build-urile de release. Fără asta, APK-ul nu poate ajunge deloc la `http://192.168.x.x:8000` — exact scenariul demonstrației |
| `ios.infoPlist.NSAllowsLocalNetworking` | echivalentul pe iOS: App Transport Security blochează altfel HTTP simplu |
| `android.allowBackup: false` | aplicația ține un token JWT în Keystore. Backup-ul automat în Google Drive al datelor aplicației e o cale de scurgere pentru o aplicație de supraveghere |

Cele două intrări de trafic necriptat sunt **limitarea C4 făcută explicită**, nu
rezolvată: traficul rămâne HTTP pe LAN, iar acum e scris în configurație că așa
e. De notat în lucrare ca atare.

Build-ul APK propriu-zis nu mai e blocat de configurație. Fără cont EAS:
`npx expo prebuild --platform android`, apoi `gradlew.bat assembleRelease` în
`android/`.

## Stratul de date: TanStack Query (decizia D4)

Înainte de D4 existau două canale scrise de mână pentru invalidarea cache-ului,
cu **forme diferite**: `journalSignals.ts` pasa id-urile șterse (fiindcă
jurnalul e paginat), iar `peopleSignals.ts` ținea un contor monoton de versiune
(fiindcă `/api/whitelist/` nu e paginat). Ambele au fost șterse.

Înlocuite de `src/api/queryClient.ts`: un singur registru de chei, cu
invalidare pe prefix.

Trei proprietăți de corectitudine vin acum din configurație, nu din codul
ecranelor:

1. **Un răspuns nu poate ateriza pe filtrul greșit.** Fiecare combinație de
   filtre e propria intrare în cache. Contorul de secvență din `useJournal` a
   fost eliminat, iar clasa de defect cu el.
2. **Cererile cu răspuns nu se reîncearcă niciodată.** Doar
   `ApiError.status === 0` (server inaccesibil) se reîncearcă, maximum de două
   ori. Mutațiile nu se reîncearcă **deloc**.
3. **`queryClient.clear()` la `signOut`**, inclusiv pe calea `onUnauthorized`.
   Împiedică un al doilea administrator din același browser să vadă rândurile
   din cache ale contului precedent. `QueryClientProvider` învelește
   `AuthProvider` exact pentru asta.

### Registrul de chei

```
journal: ['journal']                               // prefixul acoperă tot ce urmează
journalList(filters)    ['journal','list',filters]
journalEntry(id)        ['journal','entry',id]
journalFilterOptions    ['journal','filter-options']
journalByCamera(id)     ['journal','by-camera',id]
journalPurgePreview(f)  ['journal','purge-preview',f]
people: ['people'] / peopleList / person(id)
cameras: ['cameras'] / camerasList / camera(cameraId)
```

Implicite: `staleTime: 10_000`, `gcTime: 5*60_000`,
`refetchOnWindowFocus: true`, `refetchOnReconnect: true`.

**Capcană rezolvată, valabilă pentru orice fereastră de timp:** cheile
jurnalului stochează fereastra **relativă** (`'7d'`), niciodată instantul
absolut. Un `since` derivat din ceas ar fi diferit la fiecare randare, cheia nu
s-ar mai potrivi niciodată cu ea însăși, iar jurnalul s-ar reîncărca la
infinit. Instantul se calculează în interiorul funcției de cerere.

**Capcană rezolvată, valabilă pentru orice ecran de detaliu:** formularele de
detaliu se populează **o singură dată per entitate**, printr-un `useRef` care
ține id-ul deja populat. O interogare din cache întoarce un obiect nou după
fiecare reîncărcare de fundal (revenirea pe tab în browser declanșează una),
deci popularea la fiecare răspuns ar arunca în silență modificările scrise pe
jumătate. O salvare reușită pune ref-ul pe `null` ca să ceară repopularea.

## Prezentarea ca corectitudine

Patru decizii de afișare care nu sunt estetică:

- O cameră dezactivată se randează cu **stilul ambru de FAULT**, fiindcă
  backendul înregistrează `CAMERA_DISABLED` ca defect, nu ca ignorare silențioasă.
- `camera_id` apare ca needitabil, **cu motivul afișat**.
- Blocajul la ștergere se afișează **înaintea** butonului, cu lista persoanelor
  afectate.
- `new` e identificator rezervat pentru camere.

## Gărzile de rol

`RoleGate` învelește corpul ecranului în export-ul implicit, deci hook-urile nu
se montează niciodată când accesul e refuzat.

Asta a fost un **defect real găsit și reparat**: comentariul din
`app/(tabs)/_layout.tsx` susținea că ecranul de persoane aplică garda, dar nu o
aplica. Un `APP_USER` care scria `/people` pe web vedea ecranul și o eroare de
încărcare.

Același model acum în `cameras.tsx` și în grupurile `app/camera/`,
`app/person/`, `app/cleanup/`.

## Ecranul de retenție

Construit în jurul unei singure idei: o ștergere ireversibilă trebuie
**previzualizată de server**, nu estimată de client. Numărul afișat este
`total` din `GET /api/logs/` cu filtre identice.

- Ștergerea întregului jurnal cere o bifă separată, afișată **doar** în acel
  caz. O bifă cerută mereu încetează să fie citită.
- Bifa se dezarmează la fiecare schimbare de filtru: o acordare dată pentru o
  selecție nu are voie să se transfere la alta, posibil mult mai mare.
- Rezultatul spune explicit că fișierele foto **nu** se șterg.
- Nota de final spune că e o măturare manuală, nu o politică automată.

## Verificări

```powershell
cd C:\Users\bianc\Desktop\Licenta\frontend
npx tsc --noEmit
npx expo export -p web
```

A doua nu e redundantă: prinde erori de graf de import și de rutare pe care
`tsc` nu le vede.
