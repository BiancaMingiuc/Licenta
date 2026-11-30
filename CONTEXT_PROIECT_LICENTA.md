# Context tehnic — Proiect de Licență Edge AI

Acest document rezumă starea proiectului la 3 noiembrie 2026, pentru a putea relua lucrul fără să fie nevoie de reconstruirea contextului din conversații. Descrie ce există în cod, ce a fost veSistemul este împărțit în două planuri cu cerințe opuse:

planul de decizie (cameră → embedding → comparație → alertă): local, offline, determinist, fără nicio dependență de rețea;
planul de administrare (jurnal, înrolare, permisiuni): accesibil de la distanță printr-un canal criptat (VPN), iar indisponibilitatea lui nu afectează clasificarea detecțiilor.
Comportamentul la eroare este fail-loud: dacă baza de date, camera sau modelul nu răspund, sistemul emite o alertă de defect, distinctă de alerta de intrus, niciodată tăcere.

Tehnologii: backend FastAPI (Python 3.12) în arhitectură pe straturi (router / service / repository / schema); persistență SQLite locală cu migrări versionate; aplicație Expo + React Native + TypeScript care rulează din același cod pe iOS, Android și browser; PyTorch și OpenCV pentru inferență; C/C++, Cython și ARM NEON pentru optimizare.

Protecția datelor: fotografia se păstrează exclusiv pentru persoanele neidentificate, cu retenție limitată și acces restrâns administratorului; la înrolare fotografia este distrusă după calcularea vectorului. Deciziile sunt argumentate pe principiile de minimizare a datelor, limitare a scopului și retenție limitată.rificat și ce rămâne de făcut. Proiectul Firebase și cheia lui de serviciu au fost șterse și revocate; nu mai există credențiale externe în proiect.

## Scopul proiectului

Proiectul urmărește un sistem de recunoaștere facială și control al accesului, cu țintă de rulare offline pe Raspberry Pi 4 Model B. Placa achiziționată are **4 GB RAM**, nu 2 GB — vezi jurnalul din 30 noiembrie 2026 pentru specificațiile exacte și pentru decizia de a măsura pe 4 GB nativ. Contribuția științifică planificată este măsurarea inferenței AI de bază și apoi compararea ei cu o implementare optimizată hardware în C/C++ pentru ARM NEON.

Ordinea de lucru stabilită:

1. Backend și bază de date.
2. Aplicație mobilă React Native/Expo.
3. Pipeline video, model AI de bază, senzori și măsurători de referință.
4. Optimizări C/C++: IM2COL în blocuri, cache blocking, micro-kernel ARM NEON 8 × 8 și fuziunea Batch Normalization/ReLU în convoluție.

## Decizie de arhitectură: Edge AI, cloud și experiența aplicației

S-a discutat posibilitatea de a trimite imaginile camerei într-un cloud pentru recunoașterea facială, astfel încât Raspberry Pi să nu mai încarce modelul AI. Această variantă este posibilă, dar reduce memoria necesară doar pentru model/inferență: Pi-ul continuă să gestioneze camera, cadrele, compresia și conexiunea de rețea. În plus, fiecare decizie depinde de internet, poate avea latență mai mare și trimite date biometrice sensibile în afara dispozitivului. O întrerupere de internet poate opri identificarea și decizia de acces.

Pentru obiectivul științific al lucrării, inferența în cloud nu este arhitectura principală recomandată: ar elimina demonstrația optimizării inferenței pe Raspberry Pi (memorie, latență, FPS și ARM NEON). Ar putea fi menționată drept alternativă sau comparație, nu drept calea normală de procesare.

Arhitectura recomandată pentru produsul demonstrativ este hibridă:

1. Raspberry Pi captează cadrul, detectează/recunoaște fața și decide local dacă accesul este permis.
2. Lista utilizatorilor autorizați, embeddings și istoricul evenimentelor sunt păstrate local pe Pi; funcțiile de securitate continuă fără internet.
3. La înrolarea unei persoane, aplicația trimite datele către backendul FastAPI al Pi-ului, iar Pi-ul generează embedding-ul și îl salvează local.
4. Pentru administrare de acasă, telefonul accesează API-ul prin rețeaua locală. Pentru acces din afara casei, se recomandă un VPN către rețeaua de acasă, nu expunerea directă a API-ului pe internet.
5. Aplicația mobilă folosește locația telefonului doar local, ca să stabilească dacă utilizatoarea este în proximitatea camerei. Sunetul și vibrația sunt actuatori de notificare: lângă cameră se preferă notificare vizuală și vibrație, fără sunet; la distanță se poate folosi și sunet. Acest mecanism nu influențează niciodată decizia de deschidere a ușii.

Pentru obiectivul strict „zero-cloud”, notificările nu folosesc Apple Push Notification
Service, Firebase Cloud Messaging sau alt serviciu extern în MVP. Când aplicația este
conectată prin VPN, ea poate primi evenimentele de la backendul local și poate
declanșa local sunetul sau vibrația. Dacă aplicația este complet închisă sau telefonul
nu are conexiune VPN, notificarea instant fără un serviciu push extern nu este garantată;
Pi-ul continuă însă să recunoască fețele, să decidă accesul și să scrie logurile local.
Formularea tehnică pentru proiect este: **inferență, control al accesului, stocare și
procesare locală Edge AI; administrare prin VPN; notificări locale controlate de
proximitatea telefonului**.

### Decizie confirmată: senzori și actuatori ai aplicației mobile

Locația este o sursă de context/senzor, nu un actuator. Motorul de vibrație și
redarea sunetului sunt actuatori ai telefonului. În Faza 3, aplicația mobilă va:

1. obține locația cu permisiunea utilizatoarei;
2. calcula local distanța față de locația configurată a camerei;
3. folosi o rază configurabilă și o politică de rezervă când locația nu este
   disponibilă;
4. activa vibrația fără sunet când telefonul este în proximitatea camerei;
5. permite sunetul împreună cu vibrația când telefonul este la distanță;
6. nu trimite locația către cloud și, în mod normal, nu o salvează în SQLite.

GPS-ul poate fi imprecis în interior, deci raza trebuie calibrată experimental.
Pentru un comportament sigur și predictibil, locația necunoscută va permite
sunetul, nu îl va suprima. Proximitatea telefonului controlează doar prezentarea
notificării și nu acordă, revocă sau schimbă drepturi de acces.

## Decizii confirmate: acces remote prin VPN și fotografii doar la acces refuzat

Luate la 18 octombrie 2026. Acestea sunt **decizii închise**, nu opțiuni
deschise; se implementează în Faza 3. O unealtă care găsește contradicții
între ele și text mai vechi din acest document trebuie să le respecte pe
acestea.

## D3 — Sistem de supraveghere și alertare, FĂRĂ actuator de încuietoare

Luată la 27 octombrie 2026. **Această decizie anulează orice formulare din
acest document care presupune o încuietoare electrică, un releu care comandă
o yală, sau o „decizie de deschidere a ușii".** Textul mai vechi de la D1/D2
și din secțiunile de arhitectură folosește încă vocabularul de control al
accesului; unde contrazice D3, D3 are prioritate.

Decizia: camera are **exclusiv** rol de supraveghere și de înștiințare în caz
de intrus. Nu există yală electromagnetică, nu există releu care deschide o
ușă, nu există acces fizic acordat de sistem. Lista de persoane cunoscute nu
mai este o listă de persoane cu drept de intrare, ci o listă de persoane
**așteptate**, folosită pentru a decide dacă o detecție merită o alertă.

### Consecința cea mai importantă: semantica de siguranță se inversează

În modelul cu încuietoare, comportamentul corect la eroare era **fail-closed**:
dacă baza de date, camera sau modelul nu răspund, ușa rămâne închisă. Tăcerea
era varianta sigură.

În modelul de supraveghere, **tăcerea este varianta periculoasă**. Dacă
pipeline-ul cade, nimeni nu este anunțat, iar un intrus trece neobservat.
Comportamentul corect devine **fail-loud**: la eroare se emite o alertă.

Prin urmare `DetectionService.evaluate()` (redenumit din `AccessService` odată
cu D3) își păstrează proprietatea de a nu
ridica niciodată excepții, dar rezultatul implicit la eroare se schimbă de la
„refuz" la „alertă de sistem". Alerta de defect trebuie să fie **distinctă**
de alerta de intrus (`DEGRADED` vs `INTRUDER`), altfel o cameră defectă produce
alerte care par tentative de intrare.

### Vocabular (de aplicat în schemă, servicii și teste)

| Vechi | Nou | Semnificație |
|---|---|---|
| `GRANTED` | `KNOWN` | persoană așteptată, pe o cameră unde este așteptată |
| `DENIED` + `UNKNOWN_FACE` | `INTRUDER` | față nerecunoscută — alertă cu fotografie |
| `DENIED` + `CAMERA_NOT_ALLOWED` | `UNEXPECTED_ZONE` | persoană **identificată**, pe o cameră unde nu este așteptată — rămâne semnal valid de supraveghere |
| `DENIED` + `INTERNAL_ERROR` | `DEGRADED` | sistemul nu a putut evalua — alertă de defect, nu de intrus |

`allowed_cameras` nu se redenumește în schemă, dar își schimbă sensul: din
„camere pe care această persoană are drept să deschidă" în „zone în care
această persoană este așteptată". Designul multi-cameră își păstrează astfel
valoarea integral.

### Scop nou, care nu exista în modelul cu ușă

**Agregarea evenimentelor este obligatorie.** O ușă se deschide o singură dată
per prezentare. O cameră procesează continuu: o persoană care stă 30 de secunde
în cadru, la 10 FPS, generează 300 de detecții identice. Fără agregare, jurnalul
devine inutilizabil și notificările nefolosibile.

Cerință: detecțiile consecutive ale aceleiași identități (sau ale aceleiași
persoane necunoscute) pe aceeași cameră se grupează într-un **singur eveniment**
cu interval de început/sfârșit și o fotografie reprezentativă, folosind o
fereastră de inactivitate configurabilă. Se implementează în Faza 3, în stratul
service, nu în bucla de cadre.

**Notificarea devine actuatorul principal.** În modelul cu yală, lanțul se
termina la releu, iar notificarea era opțională. Acum lanțul se termină la
telefon. Prin urmare notificările locale din aplicația mobilă (fără cloud,
conform D1) nu mai sunt o funcționalitate secundară, ci livrabilul final al
sistemului.

**Fotografia devine produsul, nu un artefact secundar.** D2 rămâne valabilă în
conținut (imagine doar pentru persoane necunoscute, nu pentru cele așteptate),
dar `snapshot_path` devine obligatoriu pentru evenimentele de tip `INTRUDER`,
nu opțional.

### Impactul pe argumentul științific

Nucleul Fazei 4 este **neatins**: pipeline-ul de inferență, extragerea
embedding-ului și potrivirea cosinus sunt identice. Optimizarea NEON nu depinde
de existența unei încuietori.

Se schimbă însă **motivația metricii de latență**, și acest lucru trebuie
reformulat în lucrare. Vechiul argument („o persoană așteaptă în fața ușii,
deci latența e vizibilă") dispare. Noul argument este mai bun și trebuie scris
explicit: într-un sistem de supraveghere, cadrele sosesc la rată fixă, deci
latența per cadru determină **rata maximă susținută de procesare**. Dacă
latența depășește intervalul dintre cadre, cadrele se pierd, iar un intrus
poate traversa zona neanalizat. Latența nu mai este o problemă de confort, ci
de **acoperire a detecției**.

Două câștiguri colaterale pentru lucrare: procesarea continuă 24/7 este o
cerință mai dură decât evaluarea la cerere, deci metricile de FPS și de memorie
devin mai relevante; iar supravegherea implică mai multe fețe simultan în cadru,
ceea ce crește sarcina de calcul și întărește justificarea optimizării.

### Impactul GDPR: cazul devine mai greu, nu mai ușor

Trebuie semnalat explicit, pentru că este contraintuitiv. Controlul accesului
cu persoane înrolate care consimt este un caz juridic relativ curat.
Supravegherea continuă a unui spațiu, cu păstrarea fotografiilor unor persoane
**care nu au consimțit**, intră în regimul video-supravegherii și cere:

- delimitarea strictă a zonei monitorizate (intrare privată, **nu** spațiu
  public sau stradă);
- semnalizarea prezenței supravegherii;
- justificarea interesului legitim și retenție limitată documentată.

Consecință practică de proiectare: zona acoperită de cameră trebuie definită și
documentată în lucrare, iar retenția automată a fotografiilor (7-30 zile) nu mai
este o opțiune recomandată, ci o cerință.

### Hardware eliminat

Nu se mai cumpără: yală electromagnetică, alimentator de 12 V, modul releu
pentru încuietoare. Dispare și riscul electric asociat. Modulul RTC devine
**mai** important, nu mai puțin: jurnalul cu fotografii este acum singurul
produs al sistemului, iar un timestamp nefiabil îl invalidează complet.

### Puncte închise după D3 (confirmate de utilizatoare, 1 noiembrie 2026)

1. **Actuator hardware local: buzzer pe GPIO.** Se păstrează un actuator
   fizic, comandat prin GPIO în urma unei decizii AI locale, fără componentă
   periculoasă. Capitolul de hardware al lucrării rămâne cu senzor (cameră) și
   element de ieșire (buzzer).
2. **Rolul `PHYSICAL_ONLY` s-a redenumit `MONITORED`**, prin migrarea 4.
   Numele vechi este respins de constrângerea `CHECK` a schemei, iar rândurile
   existente au fost mapate automat la migrare.
3. **Multi-cameră pe un singur hub.** Un Pi 4 are un port CSI și patru USB,
   deci mai multe camere înseamnă mai multe fluxuri pe același hub, nu mai
   multe Raspberry Pi. Camera oficială CSI este alegerea pentru inferență
   continuă: trece prin ISP-ul hardware, deci dă pixeli gata de folosit, în
   timp ce o cameră USB cu MJPEG cere decodare JPEG pe CPU la fiecare cadru.

### Principiul care le face compatibile cu obiectivul științific

Sistemul se împarte în două planuri cu cerințe opuse:

- **Planul de decizie** (cameră → embedding → comparație → buzzer GPIO):
  integral local, offline, determinist. Nu depinde de rețea în nicio
  formă — nici verificare, nici timeout. Nu se modifică.
- **Planul de administrare** (jurnal, înrolare, permisiuni): accesibil de la
  distanță prin canal criptat. Indisponibilitatea lui nu afectează
  clasificarea detecțiilor și nici alerta locală.

Formularea pentru lucrare: decizia de acces este luată integral local, fără
dependență de rețea; administrarea este accesibilă remote printr-un canal
criptat, iar căderea acestui canal nu afectează funcționarea încuietorii.

Regulă de fier: **decizia de deschidere nu trece niciodată prin internet.**

### D1 — Acces remote prin VPN, nu prin expunerea API-ului

Decizia: VPN către rețeaua de acasă. **Tailscale** ca implementare primară
(fără port forwarding, funcționează și în spatele CGNAT, nume de host stabil
identic din casă și din afară), **WireGuard** ca alternativă fără dependențe
externe, dacă se obține IP public.

Respinse explicit:

- **Port forwarding** — API-ul care comandă o încuietoare fizică ar deveni
  public și ar fi găsit de scanere automate în câteva ore. Nu este apărabil.
- **Cloudflare Tunnel ca soluție permanentă** — traficul este decriptat la
  un terț, inacceptabil pentru date biometrice. Poate fi folosit *doar*
  punctual, pentru o demonstrație dintr-un browser străin.

Consecința tehnică importantă: prin VPN, telefonul primește o adresă virtuală
în rețeaua privată a proiectului și poate ajunge la adresa locală a Pi-ului.
Prin urmare **nu este necesară nicio modificare în codul API pentru a trece de
la LAN la acces remote**; se schimbă doar URL-ul configurabil al backendului,
dacă implementarea VPN nu oferă rutare transparentă. Cu Tailscale se poate
folosi numele stabil al dispozitivului Pi. Nu se expune portul FastAPI în
internet și nu se face port forwarding pentru API.

Fluxul operațional este:

1. Se instalează clientul VPN pe Raspberry Pi și pe telefon.
2. Pi-ul și telefonul sunt autorizate în aceeași rețea privată VPN.
3. Backendul FastAPI rămâne legat de interfața locală/VPN, nu de un port public.
4. Aplicația mobilă apelează API-ul prin adresa VPN sau numele privat al Pi-ului.
5. Raspberry Pi autentifică utilizatoarea prin JWT și aplică în continuare RBAC.
6. Când VPN-ul cade, administrarea și notificările live se opresc, dar decizia
   locală a ușii și jurnalizarea pe Pi continuă independent.

VPN-ul criptează canalul dintre telefon și Pi; nu transformă telefonul într-un
dispozitiv de procesare biometrică și nu mută baza de date în cloud. Tailscale
poate folosi un serviciu de coordonare pentru conectarea dispozitivelor, dar
traficul aplicației este criptat între capete și datele biometrice nu sunt
trimise serviciului de coordonare. Dacă cerința devine „fără niciun serviciu
extern, inclusiv pentru coordonarea VPN”, alternativa este WireGuard administrat
direct, cu endpoint public sau rutare proprie; aceasta necesită configurare
suplimentară de rețea și nu trebuie confundată cu expunerea API-ului.

Obligații pe care accesul remote le impune (nu funcționalități noi):

1. **Autentificarea devine condiție de existență.** Nu se instalează acces
   remote înainte ca login-ul să existe. Era deja pasul 1 din plan.
2. Token JWT cu durată scurtă (circa 15 minute) plus refresh token.
3. `CORSMiddleware` trebuie restrâns la lista exactă de origini.
4. Limitare la autentificare: maxim circa 5 încercări pe minut per IP.
5. TLS este obligatoriu **doar** în variantele fără VPN. WireGuard criptează
   deja tot traficul, deci HTTP simplu în interiorul tunelului este
   acceptabil.

Pentru demonstrația în fața comisiei nu se depinde de internetul sălii:
Pi-ul se conectează la un router mic sau la hotspot-ul telefonului, iar
accesul se face direct în rețeaua locală. Prin urmare **calea LAN trebuie să
rămână funcțională** chiar dacă VPN-ul este folosit zilnic, iar URL-ul de
bază al API-ului trebuie configurabil în aplicație, nu scris fix în cod.

### D2 — Fotografie salvată DOAR pentru persoană neidentificată

Decizia: nivelul „jurnal de audit cu imagini", nu flux video de la distanță.
La un eveniment `INTRUDER` sau `EMPTY_WHITELIST` — singurele în care persoana
nu a fost identificată — se salvează un JPEG mic și se atașează evenimentului.
Aplicația afișează evenimentul cu imaginea atașată.

Ce **nu** se salvează, intenționat:

- nicio imagine pentru evenimente `KNOWN` sau `UNEXPECTED_ZONE` — identitatea
  este deja în jurnal, imaginea nu adaugă informație;
- nicio imagine la înrolare — fluxul rămâne cel existent: backendul extrage
  fața 112×112×3, calculează embedding-ul, **aruncă fotografia**, salvează
  doar vectorul.

Justificarea pentru lucrare, pe principii GDPR: minimizarea datelor
(se păstrează doar ce este necesar), limitarea scopului (exclusiv probă de
securitate pentru tentative neautorizate), retenție limitată (ștergere
automată). Faptul că restricția este deliberată și documentată este un plus
la apărare, nu o limitare.

Design concret, de implementat în Faza 3:

- Coloană nouă în `logs`: `snapshot_path TEXT` (poate lipsi). Se adaugă
  printr-o migrare, împreună cu entitatea `cameras`:

  ```python
  (
      N,
      "Adaugă snapshot_path pentru evenimentele fără persoană identificată",
      ("ALTER TABLE logs ADD COLUMN snapshot_path TEXT",),
  )
  ```

- Locația fișierelor: `backend/data/snapshots/<AAAA-LL-ZZ>/<log_id>.jpg`,
  grupate pe zile ca ștergerea prin retenție să fie o simplă ștergere de
  director. Exclus din Git.
- Servire: rută dedicată, de exemplu `GET /api/logs/{id}/snapshot`, accesibilă
  **doar** cu autentificare și **doar** rolului `ADMIN`. Imaginile nu se
  includ niciodată în răspunsul de listare a logurilor.
- Retenție: implicit 30 de zile, configurabilă. Necesită o sarcină periodică
  de curățare; fără ea arhiva crește nelimitat.
- Ordinea de scriere: fișierul se scrie întâi, logul se inserează după, cu
  calea. Un log care referă un fișier inexistent trebuie tratat ca imagine
  absentă, nu ca eroare — ștergerea prin retenție produce exact această
  situație, în mod normal.
- Dimensionare: circa 30 KB per eveniment la 640×480. La 50 de evenimente
  refuzate pe zi rezultă aproximativ 45 MB pe lună, nesemnificativ pe un card
  de 32 GB — dar limita de retenție rămâne obligatorie.

### Fluxul video live — doar în rețeaua locală

Fluxul video rămâne disponibil exclusiv în LAN, nu prin VPN de la distanță.
Două motive: upload-ul unei conexiuni casnice este mult mai mic decât
download-ul și ar fi saturat de un flux continuu; și, mai important, un flux
video consumă CPU, RAM pentru buffere și bandă — **exact resursele măsurate
în Fazele 3 și 4**.

Regulă metodologică obligatorie: baseline-ul se măsoară **fără** streaming și
fără scrierea de fotografii. Scenariul cu streaming se măsoară separat și se
raportează separat. Amestecate, cifrele nu mai pot atribui diferențele
optimizărilor NEON, iar contribuția științifică a Fazei 4 devine
nedemonstrabilă.

Observație de hardware relevantă: o cameră USB care produce direct MJPEG
permite retransmiterea cadrelor deja comprimate, aproape fără cost CPU.
Camera CSI sau H.264 implică o compresie care costă. Alegerea camerei
influențează direct fezabilitatea streamingului.

### Cerință hardware descoperită: ceas de timp real

Raspberry Pi nu are ceas cu baterie. După o pană de curent, fără rețea,
ceasul pornește de la o valoare arbitrară. `backend/app/repositories/log_repo.py`
generează `timestamp` din ceasul sistemului, deci logurile de acces ar primi
date complet greșite — inacceptabil pentru un jurnal de audit care acum
include și fotografii.

Soluția aleasă pentru un sistem offline: **modul RTC pe magistrala I2C**
(circa 10–15 lei). NTP ar rezolva problema, dar reintroduce dependența de
internet exact pe planul care trebuie să rămână autonom. A treia variantă —
marcarea logurilor ca nesigure până la prima sincronizare — este corectă, dar
greu de apărat.

## D4 — Stratul de date în aplicație: TanStack Query (23 noiembrie 2026)

**Decizie luată de utilizatoare**, după clarificarea unei confuziii care a ținut
întrebarea deschisă trei sesiuni: TanStack Query a fost refuzat inițial pentru
că numele sugera cloud. Nu are nicio legătură: e un pachet npm care rulează
integral pe dispozitiv, fără cont și fără server, iar singurele cereri de rețea
pe care le face sunt cele către FastAPI-ul local.

Decizia reală era: *cod de invalidare scris de mână în fiecare ecran* versus *o
bibliotecă*. S-a ales biblioteca.

### Problema pe care o rezolvă

Când un ecran modifică date, listele deja încărcate nu știu. Înainte de D4
existau **două canale de invalidare scrise de mână, cu forme diferite**:

| Fișier (șters) | Forma | De ce era diferit |
|---|---|---|
| `frontend/src/journal/journalSignals.ts` | transmitea id-urile șterse | jurnalul e paginat; o reîncărcare ar fi aruncat toate paginile derulate |
| `frontend/src/people/peopleSignals.ts` | contor de versiune monoton | `GET /api/whitelist/` întoarce tot într-un răspuns, deci reîncărcarea nu pierde nimic |

Nu erau linii duplicate — erau două mecanisme de ținut minte simultan. Ecranul
de camere ar fi adăugat al treilea, înrolarea feței al patrulea.

### Ce înlocuiește

`frontend/src/api/queryClient.ts`: un singur registru de chei plus politica de
reîncercare. Fiecare mutație declară ce chei a afectat, iar invalidarea se face
**pe prefix** — `['journal']` acoperă toate combinațiile de filtre ținute în
cache, nu doar cea afișată.

Trei proprietăți de corectitudine vin acum din configurație, nu din codul
ecranelor:

1. **Un răspuns nu poate ajunge pe filtrul greșit.** Datele se stochează sub
   cheia lor, deci un răspuns întârziat pentru un filtru abandonat se scrie
   unde îi e locul și nu e cel randat. Contorul de cereri din `useJournal`,
   care exista exact pentru asta, a fost eliminat — clasa de defect a dispărut,
   nu paza.
2. **O cerere la care s-a răspuns nu se reîncearcă.** Un 403, 404, 409 sau 422
   e verdictul backendului, nu o eroare de transport. Doar `status === 0`
   (serverul inaccesibil) se reîncearcă, de două ori. Mutațiile **niciodată**:
   un POST repetat ar înrola de două ori aceeași persoană.
3. **Cache-ul se golește la deconectare** (`queryClient.clear()` în `signOut`,
   care e și calea pe care o ia un token revocat prin `onUnauthorized`). Pe
   laptop, în browser, un al doilea administrator care se autentifica ar fi
   văzut persoanele și evenimentele citite cu token-ul precedent.

`QueryClientProvider` înconjoară `AuthProvider`, nu invers — altfel
deconectarea nu ar putea goli cache-ul.

### Capcană rezolvată, de notat pentru ecranele viitoare

Formularele de detaliu se umplu **o singură dată per entitate**, printr-un
`useRef` care ține id-ul pentru care s-a umplut. Cache-ul întoarce un obiect nou
după fiecare reîncărcare în fundal, iar pe web simpla revenire în tab-ul
browserului declanșează una — umplut la fiecare răspuns, formularul ar fi șters
în liniște modificările pe jumătate tastate. O salvare reușită cere explicit
reumplerea, punând ref-ul pe `null`.

## D5 — Fotografia persoanei cunoscute se păstrează, cu termen (24 noiembrie 2026)

Cerută de utilizatoare. Amendează D2, care arunca fotografia oricărei persoane
identificate.

**Motivul tehnic care o justifică.** Sistemul nu are verificare de viu
(limitarea C1). O fotografie a unei persoane înrolate, ținută în fața camerei,
produce un rând `KNOWN`. Fără imagine, rândul acela e **indistinct** de
persoana reală care trece. Asta ar face ca singurul atac pe care designul îl
recunoaște să fie și singurul pe care nu îl poate proba.

**Politica nouă:**

| Motiv | Fotografie | Termen |
|---|---|---|
| `KNOWN`, `UNEXPECTED_ZONE` | păstrată | scurt, configurabil |
| `INTRUDER`, `EMPTY_WHITELIST` | păstrată | fără expirare automată |
| cele trei defecte | niciodată | — |

Partea despre defecte rămâne neschimbată și nu are voie să derive: nu e
implicată nicio persoană, deci stocarea unei imagini faciale ar colecta date
biometrice pentru un eveniment de mentenanță.

**Perioada e încă nedecisă** — 24 de ore sau 7 zile, înregistrat ca punctul
deschis A4. Implementată ca variabilă de mediu
`SNAPSHOT_RETENTION_HOURS_IDENTIFIED`, implicit 24, deci nu blochează cod.
Implicitul e varianta scurtă fiindcă atât timp cât decizia e deschisă direcția
conservatoare e cea care stochează mai puține date biometrice.

### Ce s-a implementat

- `SNAPSHOT_RETENTION_HOURS` plus `may_store_snapshot()` și
  `snapshot_expires_at()` în `detection_schema.py`, lângă `OUTCOME_BY_REASON`,
  ca bucla din proces de pe Pi să nu poată ocoli politica.
  `REASONS_KEEPING_SNAPSHOT` e acum **derivat** din tabel, nu un al doilea
  literal, deci cele două nu pot fi în dezacord.
- Migrarea **5**: coloana `snapshot_expires_at` plus un index parțial pentru
  interogarea măturătorului.
- `LogRepository.expired_snapshots()` și `clear_snapshot()`.
- `app/services/snapshot_service.py` — măturătorul, transport-agnostic.
- `tests/test_snapshots.py` — 12 teste noi. Total: **130**.

### Trei detalii care sunt corectitudine, nu finisaj

**Termenul se scrie pe rând la captură**, nu se recalculează din `timestamp` și
politica curentă. Motivul e de protecția datelor: perioada de stocare face
parte din ce i se comunică persoanei vizate la colectare, deci o fotografie
capturată sub o promisiune de 24 de ore trebuie ștearsă după 24 de ore chiar
dacă politica se relaxează ulterior la 7 zile. Recalcularea la măturare ar
extinde în silență o promisiune deja făcută.

**Fișierul se șterge înaintea golirii coloanei.** În ordinea inversă, o cădere
între cele două operații ar orfelina fișierul permanent: nimic nu ar mai ține
minte că există, deci nimic nu l-ar mai șterge.

**Garda de cale.** Descoperire din această sesiune: `snapshot_path` **nu e o
valoare internă** — ajunge ca șir pe `DetectionRequest`, prin HTTP, e stocat
textual, iar măturătorul șterge apoi fișierul pe care îl numește. Fără gardă,
lanțul transformă un șir dintr-un corp de cerere într-o **ștergere de fișier
arbitrar**. Calea se șterge doar dacă `Path(...).resolve()` cade efectiv în
`SNAPSHOT_DIR`. O cale refuzată se numără și se lasă în pace, fiindcă golirea
coloanei ar șterge singura dovadă că s-a scris o cale din afara directorului.

### Ce lipsește

Nimic nu apelează măturătorul periodic. Programarea aparține Fazei 3, când
încep să existe fotografii reale. Vezi C7.

## Documentația structurată — `docs/` (24 noiembrie 2026)

Au fost scrise 11 documente în `docs/`, care descriu sistemul **cum este acum**,
organizate pe subiecte: arhitectură, model de date, API, frontend, decizii
D1-D5, securitate și GDPR, pipeline AI, metodologia Fazei 4, dezvoltare, puncte
deschise.

**Împărțirea rolurilor, ca cele două documente să nu divergă:** `docs/` e
referința structurată și se corectează pe loc când o afirmație devine falsă.
Acest fișier rămâne jurnalul de lucru — cronologic, cu deciziile în ordinea în
care au fost luate și cu ce s-a încercat și a eșuat. Istoria din el nu se
rescrie.

Regula practică: *„cum funcționează?"* → `docs/`. *„de ce am ajuns aici?"* →
aici.

## Ecranele de camere — implementate (23 noiembrie 2026)

```
frontend/app/(tabs)/cameras.tsx     lista zonelor hub-ului
frontend/app/camera/_layout.tsx     grup de rute, SessionGate + RoleGate
frontend/app/camera/new.tsx         înregistrare
frontend/app/camera/[id].tsx        detaliu, editare, activare, ștergere
frontend/src/cameras/kinds.ts       vocabularul USB / CSI / RTSP
frontend/src/cameras/CameraRow.tsx  rândul din listă
frontend/src/cameras/CameraForm.tsx formularul comun creare/editare
```

Patru decizii de prezentare care sunt corectitudine, nu finisaj:

- **Camera dezactivată e afișată ca zonă nesupravegheată**, cu stilul ambru de
  defect, nu ca rând gri. Backendul înregistrează o detecție de la ea ca
  `CAMERA_DISABLED`, adică FAULT — nu o ignoră. Afișată doar ca inactivă, ar
  ascunde faptul că o parte din perimetru e oarbă.
- **`camera_id` e afișat ca imuabil, cu motivul.** Intră în `allowed_cameras` și
  în fiecare rând de jurnal deja scris. La creare e sugerat din nume, cu
  diacriticele desprinse prin NFD și eliminate — „Intrare Față" devine
  `intrare_fata`, pentru că „ț" precompus și „ț" cu semn combinator arată
  identic pe ecran dar sunt șiruri diferite la comparație.
- **Blocajul la ștergere e vizibil înainte de apăsare.** Pagina listează
  persoanele cărora camera le e acordată, citite din lista de persoane, fiecare
  la o apăsare de propria pagină. Backendul refuză ștergerea cu 409 și refuză
  intenționat să scoată singur camera din permisiunile oamenilor.
- **`new` e identificator rezervat.** O cameră cu id-ul `new` s-ar crea cu
  succes și ar fi apoi permanent inaccesibilă, pentru că `/camera/new` rezolvă
  la formularul de înregistrare. La persoane problema nu există — id-urile sunt
  UUID-uri generate de backend.

Pagina de cameră afișează și ultimele 5 evenimente de la ea. Răspunde la
întrebarea pe care o are de fapt un operator: raportează camera ceva? O cameră
înregistrată care n-a înregistrat nimic e fie neconectată, fie prost
configurată.

### Trei decalaje găsite pe drum și reparate

1. **`enabled` lipsea din tipul `CameraCreate`** în frontend. Backendul îl
   acceptă la creare; formularul nu-l putea trimite.
2. **`GET /api/cameras/{camera_id}` exista în backend, dar nu în clientul HTTP
   și nu era testată de nimic.** Ecranul de detaliu se încarcă din ea.
3. **Garda de rol lipsea din ecranul de persoane.** Comentariul din
   `app/(tabs)/_layout.tsx` afirma că ecranul o aplică; nu o aplica. Un
   `APP_USER` care tasta `/people` pe web vedea ecranul și o eroare de
   încărcare. Acum garda înconjoară conținutul, deci hook-urile nici nu se
   montează și cererea care ar da 403 nu pleacă. Același tipar la camere.

## Spike Etapa A — pipeline-ul de față validat pe laptop (23 noiembrie 2026)

Mediu separat, **aprobat de utilizatoare**: `.venv-ai` (Python 3.12.0, numpy
2.5.5, opencv-python 5.1.0). Separat de `.venv` pentru că
`backend/requirements.txt` trebuie să rămână reproductibil pe Raspberry Pi cu
wheel-uri ARM64, iar OpenCV și PyTorch nu sunt dependențe ale backendului.

```
spike/download_models.py   descarcă și VALIDEAZĂ cele două modele ONNX
spike/face_live.py         test live pe camera laptopului
spike/models/              ignorat de Git (38 MB de greutăți)
spike/faces/               ignorat de Git (date biometrice)
```

`.gitignore` a primit și `.venv-ai/` — regula `.venv/` existentă **nu** acoperă
un folder numit `.venv-ai`, deci fără ea s-ar fi comis tot venv-ul.

### De ce SFace și nu Tiny-ResNet în Etapa A

Etapa A răspunde la o întrebare de **corectitudine**, nu de viteză: separă
lanțul detecție -> aliniere 112×112×3 -> embedding -> cosinus identitățile?
Folosind un model despre care se știe că funcționează, se elimină trei din
cele patru cauze posibile ale unui rezultat prost. Pornind direct cu
Tiny-ResNet, un rezultat prost nu ar spune dacă vina e în model, în detecție,
în aliniere sau în comparație.

### Ce s-a verificat

| Verificare | Rezultat |
|---|---|
| Cadru gol | nicio față detectată, `None` tratat |
| `alignCrop` | ieșire **112×112×3 uint8**, exact normalizarea din specificație |
| `recognizer.feature` | embedding `(1, 128)` float32 |
| Cosinus cu sine însuși | 1.0 |
| Vector nul | gardă la 0.0, nu împărțire la zero |
| Test manual al utilizatoarei | fața proprie versus altă persoană — separă corect |

Similaritatea cosinus e calculată cu numpy, **nu** prin `recognizer.match`,
pentru că e aceeași aritmetică pe care o face `matching.py` din backend și e
operația a cărei înlocuire în C/C++ trebuie demonstrată echivalentă în Faza 4.

### Observații ale utilizatoarei și ce înseamnă

**Detectează fețe din fotografii.** Corect: o fotografie a unei feței *este* o
imagine a unei feței, iar pipeline-ul nu are detecție de viață. Impactul în
sistemul D3 nu e intrarea neautorizată (nu există yală), ci **suprimarea
alertei**: o poză a unei persoane înrolate face hub-ul să scrie `KNOWN` în loc
de `INTRUDER`. Se documentează ca limitare cu model de atac explicit; nu se
rezolvă, pentru că anti-spoofing cere senzor de adâncime sau IR activ și e o
lucrare separată, fără legătură cu optimizarea ARM. Atenuare existentă: chiar
și alerta suprimată lasă un rând în jurnal.

**Din profil nu recunoaște.** Comportament **corect**, nu defect. Trei cauze
cumulate: `alignCrop` presupune ambii ochi vizibili și deformează decupajul la
unghi mare; modelul e antrenat preponderent pe fețe aproape frontale; detectorul
însuși slăbește dincolo de ±45-60°. Un sistem care ar ghici la profil ar accepta
și străini.

Această observație **validează arhitectura în trei etape** a Fazei 3: nu se
rulează embedding pe fiecare cadru, se urmărește fața între cadre și se rulează
o singură dată, pe cadrul cu scorul de calitate cel mai bun. O trecere de 2-3
secunde produce 6-9 cadre; e nevoie de unul singur aproape frontal.

### Metrica de selecție a cadrului, implementată și verificată

`pose_from_landmarks()` și `frame_quality()` din `spike/face_live.py` sunt
funcții de modul, importabile, construite ca să fie reutilizate direct de
urmăritorul din Faza 3. Nu cer nici model în plus, nici inferență în plus —
doar cele cinci puncte pe care detectorul le întoarce oricum.

`pose_from_landmarks` întoarce deplasarea nasului față de mijlocul dintre ochi,
**normalizată prin distanța interoculară** (fără normalizare, orice față
depărtată ar fi declarată frontală), plus înclinarea liniei ochilor. Verificat
pe geometrie construită:

| Caz | Rotație | Înclinare |
|---|---|---|
| nas exact între ochi | 0.00 | 0.0° |
| nas deplasat 20 px, ochi la 80 px | 0.25 | 0.0° |
| cap înclinat 20°, nas centrat | 0.00 | 19.9° |
| puncte degenerate | 1.00 (inutilizabil) | 0.0° |

Separarea rotație/înclinare e esențială: `alignCrop` scoate înclinarea din
ecuație, deci un cap înclinat e tratat corect, unul întors nu.

`frame_quality` e **multiplicativ**, nu o medie, și asta e tot designul — un
cadru care eșuează la un singur criteriu e inutilizabil, deci un termen aproape
nul trebuie să scufunde rezultatul. Verificat:

| Cadru | Scor |
|---|---|
| frontal, clar, față mare | 0.96 |
| frontal, clar, față mică (60 px) | 0.52 |
| **față mare și clară, din profil** | **0.17** |
| față mare și frontală, mișcată | 0.24 |

Cu o medie, cadrul din profil ar fi ieșit respectabil și ar fi fost ales ca cel
mai bun cadru al trecerii — embedding-ul s-ar calcula exact pe cadrul care nu
poate fi recunoscut.

Scriptul raportează la final cosinusul mediu separat pentru cadrele acceptate și
pentru cele respinse. Prăpastia dintre cele două **este** măsurătoarea care
spune dacă selecția celui mai bun cadru își merită codul. Cifrele reale de la
utilizatoare încă nu au fost raportate.

### Avertisment permanent despre cifrele de pe laptop

Timpii afișați de `face_live.py` sunt x86, cu fereastră de previzualizare
deschisă, și **nu sunt baseline-ul lucrării**. Scriptul o spune și în docstring
și în sumarul de la final. Baseline-ul se măsoară pe Raspberry Pi, fără
previzualizare și fără scriere de fotografii, față de versiunea optimizată pe
**același** Pi.

## Baza științifică — model și cod sursă identificate (23 noiembrie 2026)

Verificat în surse, nu din memorie.

**Modelul din lucrarea de referință: ResNet-50 v1.5**, pe ImageNet, din suita
MLPerf Inference v1.0.

> Castelló, Barrachina, Dolz, Quintana-Ortí, San Juan — *High Performance and
> Energy Efficient Inference for Deep Learning on ARM Processors*,
> arXiv:2105.09187, mai 2021.

Lucrarea-fundament pentru CONVGEMM evaluează **AlexNet, ResNet-50 și VGG16**:

> San Juan, Castelló, Dolz, Alonso-Jordá, Quintana-Ortí — *High Performance and
> Portable Convolution Operators for ARM-based Multicore Processors*,
> arXiv:2005.06410, 2020.

**Codul lor este public: PyDTNN**, github.com/hpca-uji/PyDTNN, **GPL v3.0**.
Conține exact cele patru elemente din Faza 4: im2col pe blocuri integrat în
GEMM prin rutinele de packing din BLIS, selecția parametrilor de cache,
micro-kernele NEON, și fuziunea de straturi. Atenție la licență: cod copiat de
acolo face codul derivat GPL. Inspirația din abordare, cu implementare proprie,
nu obligă — și e mai valoroasă pentru o licență.

Confirmare a stackului: ei folosesc Python + **Cython** + micro-kernele NEON,
exact combinația din specificația acestui proiect.

### Ce se transferă și ce nu

| Element | La ei | Aici | Transferabil |
|---|---|---|---|
| Procesor | Carmel ARMv8.2 (Jetson AGX Xavier); Cortex-A57 (Jetson TX2) în lucrarea din 2020 | **Cortex-A72** (Pi 4) | metoda da, constantele nu |
| Cache | al lor | L1d 32 KB, L2 1 MB partajat | `m_c`, `n_c`, `k_c` **se rederivă** |
| Model | ResNet-50 v1.5, clasificator ImageNet | extractor de embedding de față | trunchiul de convoluții e același |
| Tehnici | CONVGEMM, cache blocking, NEON, fuziune BN | identice | da, integral |

Diferența de hardware nu e o slăbiciune, e **contribuția**: metoda se portează
pe o altă microarhitectură ARM, cu altă ierarhie de memorie, și parametrii se
rederivă.

Neverificat încă, de nu afirmat în lucrare până atunci: dacă micro-kernelul lor
folosește exact un bloc de registre 8×8. Valoarea corectă pentru A72 se derivă
din numărul de registre NEON, nu se copiază.

### Criteriu de alegere a modelului, decis tehnic

Modelul trebuie să aibă **convoluții standard 3×3 și 1×1, BatchNorm și ReLU** —
exact blocurile pe care lucrarea lor optimizează.

**Se exclude familia MobileNet / MobileFaceNet**, deși pare alegerea evidentă
pentru un dispozitiv mic: convoluțiile depthwise-separable nu se transformă în
GEMM în același fel, sunt limitate de lățimea de bandă la memorie și nu au de
unde să câștige din cache blocking sau din micro-kernel vectorizat. S-ar
optimiza un model pe care optimizarea nu-l atinge, și s-ar pierde posibilitatea
de a se sprijini pe lucrarea de referință.

### Tiny-ResNet e o arhitectură, nu un model

Clarificare făcută utilizatoarei: arhitectura e scheletul, modelul e scheletul
plus **greutățile**. Un Tiny-ResNet inițializat aleator produce vectori de 128
de numere care arată normal și nu înseamnă nimic — exact capcana observată la
verificare, unde două imagini de zgomot pur au dat cosinus 0.78. De aici și
necesitatea porții de detecție: nu e o optimizare, e ce garantează că intrarea
e o față.

## Structura proiectului observată

```text
Licenta/
├── backend/
│   ├── main.py
│   ├── requirements.txt          # versiuni FIXATE
│   ├── app/
│   │   ├── config/
│   │   │   ├── database.py       # conexiuni + mecanismul de migrare
│   │   │   └── security.py       # bcrypt, JWT, limitare de rată
│   │   ├── dependencies/
│   │   │   └── auth.py           # dependențele care aplică autentificarea și RBAC
│   │   ├── repositories/
│   │   │   ├── camera_repo.py
│   │   │   ├── user_repo.py
│   │   │   └── log_repo.py
│   │   ├── routers/
│   │   │   ├── auth_router.py
│   │   │   ├── user_router.py
│   │   │   ├── camera_router.py
│   │   │   ├── log_router.py
│   │   │   ├── detection_router.py
│   │   │   └── simulation_router.py
│   │   ├── schemas/
│   │   │   ├── auth_schema.py
│   │   │   ├── user_schema.py
│   │   │   ├── camera_schema.py
│   │   │   ├── detection_schema.py
│   │   │   └── log_schema.py
│   │   └── services/
│   │       ├── auth_service.py
│   │       ├── user_service.py
│   │       ├── camera_service.py
│   │       ├── detection_service.py  # clasificarea fail-loud
│   │       ├── matching.py           # BASELINE: a nu se optimiza
│   │       ├── whitelist_cache.py
│   │       └── log_service.py
│   ├── tests/
│   │   ├── __init__.py
│   │   ├── base.py               # bază temporară + client autentificat
│   │   ├── test_api.py           # CRUD + simulare + paginare + coerență
│   │   ├── test_auth.py          # autentificare + aplicarea RBAC
│   │   ├── test_cameras.py       # camere + validarea permisiunilor
│   │   ├── test_detection.py     # clasificare, prag, politica de fotografii
│   │   ├── test_journal.py       # filtre, paginare, ștergere în masă
│   │   ├── test_people.py        # roluri, tranziții, ultimul ADMIN
│   │   └── test_migrations.py    # mecanismul de migrare
│   ├── tools/
│   │   ├── create_admin.py       # creează primul ADMIN (bootstrap local)
│   │   └── inspect_db.py         # utilitar de depanare, nu parte din aplicație
│   └── data/                     # baza SQLite + jwt_secret.key, excluse din Git
├── frontend/
│   ├── app/                      # rutele expo-router
│   │   ├── _layout.tsx
│   │   ├── index.tsx
│   │   ├── login.tsx
│   │   ├── (tabs)/               # journal, people, profile
│   │   ├── event/[id].tsx        # detaliul unui eveniment
│   │   └── person/               # new.tsx, [id].tsx
│   ├── src/
│   │   ├── api/                  # client.ts, types.ts (contract tipizat)
│   │   ├── auth/                 # AuthContext, RoleGate, SessionGate, storage
│   │   ├── cameras/, journal/, people/
│   │   └── theme/theme.ts        # temă Material 3
│   ├── app.json
│   ├── package.json
│   └── tsconfig.json
├── .venv/                        # mediu virtual Python 3.12
├── .gitignore
└── README.md
```

Fișierele versiunii Firestore (`backend/database.py`, `backend/app/config/firebase.py`,
`backend/firebase_credentials.json`) au fost șterse. Nu există nicio referință
rămasă la Firebase în backend.

## Backend — implementat pentru dezvoltare locală fără hardware

Backendul folosește FastAPI. `backend/main.py` creează aplicația, configurează CORS și înregistrează routerele pentru whitelist și loguri. Ruta rădăcină `GET /` returnează un mesaj de confirmare. Documentația generată automat de FastAPI este disponibilă la `/docs`, iar schema OpenAPI la `/openapi.json`.

Codul este împărțit pe straturi:

- **Routers** (`backend/app/routers/`) declară rutele HTTP și validează cererile cu schemele Pydantic.
- **Services** (`backend/app/services/`) aplică logica aplicației și transformă situațiile de tip „nu există” sau „cerere goală” în răspunsuri HTTP.
- **Repositories** (`backend/app/repositories/`) citesc și scriu datele în SQLite.
- **Schemas** (`backend/app/schemas/`) descriu și validează datele de intrare/ieșire.
- **Config** (`backend/app/config/`) inițializează schema SQLite prin migrări (`database.py`) și oferă primitivele de securitate (`security.py`).
- **Dependencies** (`backend/app/dependencies/auth.py`) aplică autentificarea și rolurile, declarativ, pe fiecare rută.

### API autentificare

Prefixul rutelor este `/api/auth/`:

| Metodă | Rută | Rol necesar | Comportament |
|---|---|---|---|
| POST | `/api/auth/login` | — | Email + parolă; returnează token JWT, `expires_in`, `role`, `hub_id`, `user_id`. 401 la credențiale greșite, 429 la peste 5 încercări/minut. |
| GET | `/api/auth/me` | autentificat | Identitatea contului: rol, hub, nume, camere permise. Fără `embedding` și fără `password_hash`. |
| GET | `/api/auth/policy` | — | Parametri publici pentru ecranul de login (durata ferestrei de limitare). |

Token-ul se trimite în antetul `Authorization: Bearer <token>`.

### API whitelist / utilizatori

Prefixul rutelor este `/api/whitelist/`. **Toate rutele cer rolul ADMIN**, iar
`hub_id` este preluat din token, nu din cerere:

| Metodă | Rută | Comportament |
|---|---|---|
| GET | `/api/whitelist/` | Listează utilizatorii hub-ului apelantului. Răspunsul este `UserPublic[]`, fără `embedding`. |
| GET | `/api/whitelist/{doc_id}` | Returnează utilizatorul și logurile asociate; 404 dacă lipsește sau aparține altui hub. |
| POST | `/api/whitelist/` | Creează un utilizator; **201 Created**. 422 la combinație invalidă rol/email/parolă, 409 la email duplicat. |
| PUT | `/api/whitelist/{doc_id}` | Actualizare parțială cu `exclude_unset`, deci un câmp poate fi golit intenționat. 409 la retrogradarea ultimului ADMIN. |
| DELETE | `/api/whitelist/{doc_id}` | Șterge utilizatorul; 409 dacă este ultimul ADMIN al hub-ului. |

Schema de intrare acceptă `name`, `role`, `email`, `allowed_cameras`,
`embedding` și `password`. `hub_id` și `has_app_access` **nu** sunt acceptate
de la client: primul vine din token, al doilea este derivat din rol, ca să nu
existe două surse de adevăr. Rolurile permise sunt `ADMIN`, `APP_USER` și
`MONITORED`.

Parola este obligatorie pentru `ADMIN`/`APP_USER` (împreună cu emailul, care
este identitatea de login) și interzisă pentru `MONITORED`.

### API jurnal de supraveghere

Prefixul rutelor este `/api/logs/`:

| Metodă | Rută | Rol necesar | Comportament |
|---|---|---|---|
| GET | `/api/logs/?camera_id=cam_entrance&limit=100&offset=0` | ADMIN sau APP_USER | Pagină de evenimente: `{items, total, limit, offset}`. ADMIN vede tot hub-ul; APP_USER vede **doar propriile** evenimente, restricție impusă de server. |
| POST | `/api/logs/` | ADMIN | Creează un eveniment, cu timestamp UTC generat de backend; **201 Created**. Respinge cu 422 o combinație incoerentă status/identitate, iar `user_name` este derivat din persoana referită, nu preluat de la client. |
| DELETE | `/api/logs/` | ADMIN | Ștergere în masă, cu filtre opționale `camera_id`, `status`, `before`. Cere `confirm=true`; garda stă în stratul service, ca nicio altă cale de apel să nu o poată ocoli. Cu `before`, este mecanismul politicii de retenție din D2. |
| DELETE | `/api/logs/{doc_id}` | ADMIN | Șterge evenimentul; 404 dacă lipsește sau aparține altui hub. |

`limit` are valoarea implicită 100 și maximul 500. Ordonarea este
`timestamp DESC, id DESC` — al doilea criteriu previne repetarea sau sărirea
unui rând între pagini când două evenimente au același timestamp.

`snapshot_path` **nu** este expus în răspuns. Lista de loguri poate fi citită
și de un `APP_USER`, iar fotografiile intrușilor sunt date biometrice:
clientul primește doar `has_snapshot: true/false`. Servirea imaginii se face pe
o rută dedicată, restrânsă la ADMIN, care se implementează împreună cu captura
reală în Faza 3.

### API camere

Prefixul rutelor este `/api/cameras/`. Citirea este permisă oricui se poate
autentifica (aplicația are nevoie de numele camerelor ca să afișeze logurile
citibil); scrierea cere ADMIN, pentru că o cameră nouă extinde perimetrul
fizic controlat.

| Metodă | Rută | Rol | Comportament |
|---|---|---|---|
| GET | `/api/cameras/` | ADMIN sau APP_USER | Listează camerele hub-ului. |
| GET | `/api/cameras/{camera_id}` | ADMIN sau APP_USER | Detaliul unei camere; 404 dacă lipsește. |
| POST | `/api/cameras/` | ADMIN | Înregistrează o cameră; **201**. 409 dacă `camera_id` există deja în hub. |
| PUT | `/api/cameras/{camera_id}` | ADMIN | Modifică `name`, `kind`, `source`, `enabled`. |
| DELETE | `/api/cameras/{camera_id}` | ADMIN | Șterge camera; **409** dacă este încă permisă unor utilizatori. |

Cheia primară este compusă `(hub_id, camera_id)`: `camera_id` trebuie să fie
unic **în hub**, nu global, deci două hub-uri pot avea fiecare o cameră
numită `cam_entrance`.

`camera_id` este restrâns la `^[a-z0-9_]{2,40}$`. Motivul nu este estetic:
identificatorul ajunge în `allowed_cameras`, în URL-uri și în jurnalul de
audit, iar un identificator cu spații sau diacritice ar putea fi scris în mai
multe feluri, făcând comparația de permisiuni să eșueze silențios.

`camera_id` **nu poate fi redenumit** prin `PUT`: ar invalida tacit toate
referințele din `allowed_cameras` și din logurile deja scrise. Se schimbă doar
`name`, care este eticheta afișată.

Ștergerea unei camere încă acordate este **refuzată**, nu cascadată.
Alternativa — eliminarea automată din `allowed_cameras` — ar retrage permisiuni
fizice fără ca administratorul să fi cerut asta; într-un sistem de control al
accesului, o retragere tacită de drepturi este mai periculoasă decât o eroare
clară.

### API detecție

| Metodă | Rută | Rol | Comportament |
|---|---|---|---|
| POST | `/api/detection/evaluate` | ADMIN | Primește `camera_id`, `embedding` și opțional `snapshot_path`; returnează `outcome`, `reason`, scorul, pragul și id-ul evenimentului scris. |

Răspunsul este **mereu 200**, inclusiv la alertă: alerta este un rezultat
valid al operației, nu o eroare a cererii. Un 403 ar amesteca „tu, apelantul,
nu ai dreptul" cu „persoana din fața camerei nu este așteptată aici".

`score` și `threshold` sunt returnate intenționat. Fără ele o alertă nu poate
fi diagnosticată — „nu a fost recunoscut" și „a fost recunoscut la 0.48, sub
pragul de 0.5" arată identic — iar calibrarea pragului din Faza 3 ar fi orbă.

### SQLite local și simulare fără hardware

Repository-urile active folosesc SQLite, nu Firestore. Schema este inițializată prin migrări la pornirea FastAPI (vezi secțiunea despre `PRAGMA user_version`); baza implicită este `backend/data/access_control.sqlite3`, iar locația poate fi schimbată prin variabila `ACCESS_CONTROL_DB_PATH`. Directorul implicit este exclus din Git. Tabelele `users` și `logs` au indecși pentru hub/cameră/timestamp și utilizator; ștergerea unui utilizator păstrează logurile și setează `user_id` la `NULL`.

`POST /api/simulation/detection` creează un eveniment simulat — persoană cunoscută sau intrus — fără cameră și fără model AI, și cere rolul **ADMIN**. Pentru o persoană cunoscută este necesar un `user_id` existent, din același hub. Endpointul este destinat dezvoltării și nu constituie recunoaștere reală. Atenție: primește `expected` ca boolean de la client și îl crede, nu verifică `allowed_cameras` și nu compară niciun embedding, deci nu este un model pentru endpointul real de detecție. Restricția la ADMIN există pentru că altfel orice client ar putea falsifica jurnalul de audit.

Fișierele versiunii Firestore au fost șterse din proiect. Cheia de serviciu Google
care exista în `backend/firebase_credentials.json` **a fost revocată de utilizatoare
pe 3 noiembrie 2026**, iar proiectul Firebase a fost șters complet din consola
Google Cloud. Nu copia secrete în cod, documentație, mesaje de eroare sau
repository.

SQLite permite dezvoltarea locală pe calculator și poate rula ulterior pe Pi, dar datele nu se sincronizează automat cu Firestore sau cu telefonul. Baza locală singură nu oferă acces remote, push notifications ori o aplicație frontend funcțională.

### Migrarea schemei (`PRAGMA user_version`)

Schema nu se mai creează ad-hoc la pornire. `backend/app/config/database.py`
conține un mecanism de migrare versionat, necesar pentru că schema este
definită în cod și trebuie aplicată și pe baze care există deja.

Problema rezolvată: `CREATE TABLE IF NOT EXISTS` este ignorat complet când
tabela există, deci o coloană adăugată acolo nu apare niciodată pe o bază
veche. Codul ar cere coloana, baza nu ar avea-o, iar eroarea `no such column`
ar apărea direct pe Raspberry Pi.

Mecanismul:

- `MIGRATIONS` este o secvență de `(versiune, descriere, instrucțiuni SQL)`.
- `LATEST_SCHEMA_VERSION` se calculează automat din `MIGRATIONS`.
- Versiunea fiecărei baze este stocată în fișier, în `PRAGMA user_version`.
- `initialize_database()` aplică doar migrările cu versiune mai mare decât
  cea din fișier, în ordine crescătoare, și returnează lista celor aplicate.
- Fiecare migrare rulează într-o tranzacție explicită `BEGIN`/`COMMIT`
  împreună cu incrementarea versiunii: ori se aplică integral, ori deloc.
- O bază cu versiune mai NOUĂ decât codul oprește pornirea cu `RuntimeError`,
  în loc să scrie într-o schemă necunoscută.

Migrarea 1 este o migrare de bază (*baseline*): folosește `IF NOT EXISTS`, ca
să funcționeze atât pe o bază goală, cât și pe baza existentă creată înainte
de introducerea mecanismului (`user_version = 0`, dar tabele prezente). Baza
reală din `backend/data` a fost adoptată astfel, fără pierdere de date, și
este acum la versiunea 1.

Regulă de lucru: o migrare deja livrată nu se modifică niciodată, pentru că
bazele existente au aplicat-o deja și nu o vor mai rula. Orice corecție devine
o migrare nouă, cu versiune următoare.

Migrările livrate până acum:

| Versiune | Conținut |
|---|---|
| 1 | schema de bază: `users`, `logs` și indecșii aferenți |
| 2 | `users.password_hash` + index unic parțial pe `email` |
| 3 | tabela `cameras`, `logs.snapshot_path` (decizia D2) și crearea camerei implicite pentru hub-urile care aveau deja utilizatori |
| 4 | vocabularul D3: rolul `MONITORED`, motivele de detecție, `cam_entrance`, `Unknown Person` |

Migrarea 3 conține și o migrare de **date**, nu doar de schemă: utilizatorii
existenți aveau `allowed_cameras = ["cam_intrare"]` (denumirea de atunci,
tradusă în `cam_entrance` de migrarea 4), iar din momentul în care
permisiunile sunt validate împotriva tabelei `cameras`, o tabelă goală ar fi
invalidat dintr-o dată toate permisiunile existente.

Migrarea 4 este tot o migrare de date: traduce rolurile, motivele, id-urile de
cameră și numele implicit, inclusiv în lista JSON din `allowed_cameras`.
Literalele românești din migrările 1-3 **nu se modifică niciodată** — o
migrare deja aplicată descrie schema de la momentul ei, iar editarea ei ar
face ca o bază nouă să primească altă schemă decât una existentă, ambele
raportând aceeași versiune.

Forma unei migrări noi:

```python
(
    4,
    "Descrierea schimbării",
    ("ALTER TABLE users ADD COLUMN embedding_dim INTEGER",),
)
```

Mecanismul este acoperit de `backend/tests/test_migrations.py`: bază goală,
idempotență la a doua pornire, adoptarea unei baze fără versiune cu păstrarea
datelor, și respingerea unei baze mai noi decât codul.

### Autentificare, RBAC și izolare multi-tenant

Implementat în versiunea API 0.3.0. Până aici, rolurile erau doar valori text
într-o coloană: nicio rută nu verifica identitatea apelantului. Firebase
Authentication oferea această funcționalitate ca serviciu; după trecerea la
SQLite, ea a devenit responsabilitatea aplicației.

**Fișiere noi**

| Fișier | Rol |
|---|---|
| `backend/app/config/security.py` | primitive criptografice: hash bcrypt, emitere/validare JWT, limitare de rată |
| `backend/app/schemas/auth_schema.py` | `LoginRequest`, `TokenResponse`, `CurrentUser` |
| `backend/app/services/auth_service.py` | verificarea credențialelor și emiterea token-ului |
| `backend/app/dependencies/auth.py` | dependențele FastAPI care aplică autentificarea și rolurile |
| `backend/app/routers/auth_router.py` | `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/policy` |
| `backend/tools/create_admin.py` | creează primul ADMIN, local, rezolvând dependența circulară de pornire |
| `backend/tests/base.py` | bază de test cu bază temporară, ADMIN existent și client autentificat |
| `backend/tests/test_auth.py` | teste pentru autentificare și aplicarea RBAC |

**Alegeri tehnice și motivele lor**

- **bcrypt**, nu o funcție hash rapidă (`sha256`). Viteza ajută atacatorul;
  bcrypt este lent deliberat și include un salt unic per parolă, deci două
  persoane cu aceeași parolă au hash-uri diferite.
- **PyJWT**, nu `python-jose`: mai puține dependențe, bibliotecă de referință.
- **HS256**, secret simetric: aceeași aplicație emite și verifică token-ul.
- Algoritmul este specificat explicit la decodare (`algorithms=["HS256"]`),
  ceea ce previne atacul în care un token este trimis cu `alg: none`.
- Costul bcrypt este configurabil prin `ACCESS_CONTROL_BCRYPT_ROUNDS` **doar**
  pentru teste (suita trecea de la 44 s la 9 s); producția folosește 12 runde.

**Regulile RBAC aplicate**

| Operație | ADMIN | APP_USER | MONITORED |
|---|---|---|---|
| Autentificare | da | da | **imposibilă prin construcție** |
| Listare/creare/modificare/ștergere persoane | da | 403 | — |
| Citire jurnal | tot hub-ul | **doar ale sale** | — |
| Scriere/ștergere evenimente, simulare | da | 403 | — |
| Profil propriu (`/api/auth/me`) | da | da | — |

`MONITORED` nu primește niciodată parolă: coloana `password_hash` rămâne
`NULL`, iar autentificarea eșuează fără cod special de verificare. Al treilea
nivel RBAC rezultă din schemă, nu din logică.

**Izolarea multi-tenant devine reală.** `hub_id` nu mai este parametru de
query sau câmp în corpul cererii: este preluat din token. Înainte, orice
client putea citi datele altui hub schimbând un parametru în URL, deci
izolarea era o convenție. Verificarea se aplică și la citirea unui utilizator
după `id` (404, nu 403 — un 403 ar confirma că id-ul există în alt hub).

**Decizii de securitate implementate**

- Mesaj unic la eșec de login (email inexistent, parolă greșită, cont fără
  acces produc același 401 cu același text), ca să nu se poată enumera
  conturile existente.
- Timp egalizat: când emailul nu există se consumă totuși timpul unei
  verificări bcrypt, altfel diferența de durată ar permite enumerarea.
- Limitare de rată la login: 5 încercări pe minut per IP, verificată înaintea
  oricărui calcul. Starea este în memoria procesului — suficient pentru un
  singur proces uvicorn pe Pi, nedistribuită între workeri.
- Token cu durată scurtă: 15 minute, conform deciziei D1 (acces remote).
- **Revocare imediată**: fiecare cerere reîncarcă utilizatorul din baza de
  date. Costă o citire SQLite în plus, dar un token valabil 15 minute ar
  funcționa altfel și după ștergerea contului. Pentru control de acces,
  revocarea nu poate aștepta expirarea.
- Schimbarea rolului invalidează token-ul (401, reautentificare necesară), în
  loc să ridice sau să păstreze privilegii vechi.
- Retrogradarea la `MONITORED` șterge `password_hash`, ca un fost
  `APP_USER` să nu păstreze credențiale valabile.
- Ultimul ADMIN al unui hub nu poate fi șters sau retrogradat (409): altfel
  recuperarea ar cere acces fizic la fișierul bazei.
- Secretul JWT vine din `ACCESS_CONTROL_JWT_SECRET`. În lipsa lui, în
  dezvoltare, se generează o dată și se păstrează în `backend/data/jwt_secret.key`
  (director exclus din Git). **Un secret implicit scris în cod a fost respins
  intenționat**: ar permite oricui citește repository-ul să emită token-uri.

**Scurgerile de date închise**

`GET /api/whitelist/` returna vectorul biometric (`embedding`) al fiecărui
utilizator către orice client. Modelele de ieșire `UserPublic` / `UserDetail`
elimină atât `embedding`, cât și `password_hash`. În locul vectorului există
`has_embedding: bool` — interfața are nevoie să știe *dacă* o persoană este
înrolată, nu care este vectorul ei.

**Bootstrap: primul administrator**

Toate rutele de administrare cer ADMIN, dar o bază nouă nu are niciun ADMIN.
Dependența circulară este rezolvată de `backend/tools/create_admin.py`, rulat
pe mașina respectivă. Rădăcina de încredere este accesul fizic la dispozitiv:
cine poate rula scriptul poate oricum modifica direct fișierul SQLite.

Alternativele au fost respinse explicit: o rută HTTP de inițializare activă
până la primul ADMIN ar fi o fereastră în care oricine din rețea preia
sistemul; o parolă implicită de administrator este cel mai răspândit mod în
care se compromit dispozitivele IoT.

```powershell
cd C:\Users\bianc\Desktop\Licenta\backend
python tools\create_admin.py --name "Bianca" --email bianca@exemplu.ro
```

Parola este cerută interactiv, nu ca argument — un argument ar rămâne în
istoricul terminalului.

**Paginare și CORS**

`GET /api/logs/` returnează acum `{items, total, limit, offset}`, cu `limit`
implicit 100 și maxim 500. Ordonarea include `id` ca al doilea criteriu,
altfel două evenimente din aceeași milisecundă ar putea fi repetate sau sărite
între pagini.

`allow_origins=["*"]` a fost înlocuit cu o listă explicită, configurabilă prin
`ACCESS_CONTROL_CORS_ORIGINS`.

### Clasificarea detecției: potrivire, prag, cache și fail-loud

Implementat în versiunea API 0.4.0, rescris de decizia D3 în 0.5.0.

**Fișiere noi**

| Fișier | Rol |
|---|---|
| `backend/app/repositories/camera_repo.py` | acces la date pentru `cameras` |
| `backend/app/services/camera_service.py` | reguli pentru camere + validarea `allowed_cameras` |
| `backend/app/schemas/camera_schema.py` | DTO-urile de cameră, cu formatul `camera_id` |
| `backend/app/routers/camera_router.py` | rutele `/api/cameras/` |
| `backend/app/services/matching.py` | **baseline-ul** de similaritate cosinus, Python pur |
| `backend/app/services/whitelist_cache.py` | cache-ul în memorie al fețelor înrolate |
| `backend/app/services/detection_service.py` | clasificarea detecției, fail-loud |
| `backend/app/schemas/detection_schema.py` | cererea, rezultatul și invariantul de coerență |
| `backend/app/routers/detection_router.py` | ruta `/api/detection/evaluate` |
| `backend/tests/test_cameras.py`, `test_detection.py` | testele de camere și de clasificare |

**Serviciul este transport-agnostic, intenționat.** `DetectionService.evaluate()`
nu ridică `HTTPException` și nu știe nimic despre HTTP, pentru că apelantul
principal va fi bucla de recunoaștere de pe Raspberry Pi, care rulează **în
același proces** și nu are cerere, răspuns sau cod de stare. Ruta HTTP este un
al doilea apelant al aceleiași funcții, pentru testare și demonstrație.

**Fail-loud, fără excepții.** `evaluate()` nu ridică niciodată o excepție.
Orice situație neprevăzută — cameră inexistentă sau dezactivată, whitelist
goală, vector de dimensiune incompatibilă, eroare internă — produce un
rezultat, niciodată tăcere. Până la D3 rezultatul implicit era `DENIED`,
pentru că sistemul comanda o yală și „nu știu" trebuia să aibă același efect
fizic ca „nu". După D3 rezultatul implicit este `FAULT` cu motivul `DEGRADED`:
într-un sistem de supraveghere, tăcerea este varianta periculoasă, iar o
excepție propagată în bucla de cadre ar opri supravegherea cu totul.

Garanția e verificată de un test care injectează un repository ce aruncă
mereu — echivalentul cel mai apropiat al unei baze căzute pe Pi.

Rezultatul are **două niveluri separate**, nu unul. `reason` este motivul fin,
scris în jurnal și numărat în capitolul de evaluare: `KNOWN`, `INTRUDER`,
`UNEXPECTED_ZONE`, `EMPTY_WHITELIST`, `CAMERA_UNKNOWN`, `CAMERA_DISABLED`,
`DEGRADED`. `outcome` este ce trebuie **făcut**: `KNOWN`, `ALERT` sau `FAULT`.
Maparea trăiește într-un singur loc, `OUTCOME_BY_REASON`.

Separarea există pentru că alerta de intrus și alerta de defect au
destinatari diferiți: prima e un semnal de securitate, a doua e mentenanță.
Contopite, o cameră stricată ar produce notificări care arată ca tentative de
intrare, iar utilizatorul ar învăța să le ignore — exact comportamentul care
face un sistem de alertare inutil.

Două clasificări care par surprinzătoare și sunt deliberate: `EMPTY_WHITELIST`
este `ALERT`, nu `FAULT`, pentru că o casă păzită fără nimeni înrolat trebuie
să alerteze la oricine apare; `CAMERA_DISABLED` este `FAULT`, nu `ALERT`,
pentru că administratorul a oprit camera intenționat, dar o buclă care
trimite cadre de pe ea înseamnă configurație incoerentă.

**Ordinea verificărilor este deliberată: camera întâi, identitatea după.** O
cameră dezactivată este clasificată înainte de orice comparație, deci nu se
consumă CPU degeaba — ceea ce contează pe Pi, unde bucla rulează continuu.

**O alertă pentru persoană cunoscută păstrează identitatea în jurnal.** Dacă
fața se potrivește dar camera nu este o zonă așteptată, evenimentul conține
`user_id` și numele. O alertă anonimă ar face imposibil de aflat cine a fost
unde — exact întrebarea pentru care există un jurnal de audit.

**Cache-ul whitelist-ei** (`whitelist_cache`) ține în memorie doar utilizatorii
cu embedding înrolat. Invalidarea este **explicită, nu pe timp**: `UserService`
apelează `invalidate(hub_id)` după orice creare, modificare sau ștergere. Un
cache cu TTL ar însemna o fereastră în care o persoană ștearsă încă nu
generează alertă — inacceptabil, chiar dacă durează câteva secunde.
Invalidarea se face după *orice* modificare, nu doar la schimbarea feței: o
modificare a `allowed_cameras` schimbă rezultatul la fel de direct.

Limitare cunoscută: cache-ul trăiește în memoria procesului. Cu mai mulți
workeri uvicorn fiecare ar avea propria copie, iar invalidarea unuia nu ar
ajunge la ceilalți. Arhitectura rulează un singur proces pe Pi, deci situația
nu apare; dacă se adaugă workeri, invalidarea trebuie să devină un semnal
între procese.

**`matching.py` este baseline-ul științific și NU trebuie optimizat.** Este
scris în Python pur, fără numpy, intenționat: dependențele de pe Pi rămân
minime, iar măsurătoarea reflectă Python pur, nu BLAS-ul optimizat din spatele
numpy — ceea ce ar amesteca două optimizări diferite în aceeași cifră. Exact
`cosine_similarity` și `find_best_match` sunt funcțiile înlocuite în Faza 4 de
nucleul C/C++ cu intrinseci ARM NEON. Cifrele de referință (latență per cadru,
FPS, RAM) trebuie colectate cu această versiune.

Candidații cu dimensiune incompatibilă sunt **ignorați**, nu tratați ca
eroare: o whitelist poate conține temporar vectori produși de o versiune
anterioară a modelului, iar o excepție ar bloca întreaga buclă pentru un
singur rând vechi. Ignorarea face ca persoana să nu fie recunoscută — deci
produce o **alertă de intrus**, nu tăcere. După D3 asta este comportamentul
corect: o notificare falsă se inspectează și se închide, un intrus ratat nu
se observă niciodată.

**Pragul (`ACCESS_CONTROL_MATCH_THRESHOLD`, implicit 0.5) nu este o valoare
validată de securitate.** Este un punct de pornire. Trebuie calibrat în Faza 3
pe date reale, raportând rata de respingere falsă și rata de acceptare falsă,
iar valoarea aleasă trebuie documentată în lucrare. Un prag necalibrat pe un
sistem de supraveghere este o vulnerabilitate, nu un detaliu de configurare.

**Aplicarea deciziei D2 este în cod, într-un singur loc.** `DetectionService._build`
păstrează `snapshot_path` doar când persoana **nu** a fost identificată. Dacă
persoana este cunoscută, imaginea este aruncată — identitatea ei este deja
în jurnal, iar o fotografie în plus ar fi date biometrice fără scop. La un
defect nu se păstrează nimic. Testele verifică toate cazurile.

**Limitare de securitate, de rezolvat înainte de un nod de cameră separat:**
ruta `/api/detection/evaluate` cere rolul ADMIN, adică o identitate de OM. Un
dispozitiv nu are email și parolă. Pentru un al doilea dispozitiv care întreabă
hub-ul este nevoie de autentificare de mașină — un token de dispozitiv, emis
per cameră și revocabil independent de conturile utilizatorilor. Nu a fost
inventat acum, ca să nu existe un al doilea mecanism de autentificare
nefolosit și netestat.

### Mediul local și pornirea backendului

Mediul virtual `.venv` din rădăcina proiectului este funcțional și conține
pachetele din `backend/requirements.txt`, cu **versiuni fixate**. Fixarea
este necesară pentru reproductibilitate: aceleași versiuni trebuie să
funcționeze pe laptop (Windows x86_64) și pe Raspberry Pi (ARM64).

Rutina de pornire:

```powershell
cd C:\Users\bianc\Desktop\Licenta
.\.venv\Scripts\Activate.ps1
cd backend
python -m uvicorn main:app --reload --port 8000
```

După activare promptul afișează `(.venv)`, iar comanda `python` folosește
interpretorul din mediul virtual. Activarea este valabilă doar în fereastra
curentă de terminal.

Capcane de mediu, verificate:

- Pe acest laptop există Python 3.12 **și** 3.14. Comanda `py` fără argument
  pornește 3.14, care nu are pachetele proiectului. Fără venv activat,
  versiunea corectă se invocă explicit: `py -3.12`.
- `main.py` se află în `backend`, iar importurile sunt de forma
  `from app.config...`. Pornirea din rădăcină fără `--app-dir backend` nu
  găsește modulul `main`.
- Dacă `Activate.ps1` este blocat de politica de execuție Windows, se
  rezolvă o singură dată cu
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

Testele automate, din folderul `backend`:

```powershell
python -m unittest discover -s tests -v
```

Starea curentă: **105 de teste, toate trec** (rulate pe 3 noiembrie 2026 —
migrări, CRUD, paginare, filtre de jurnal, ștergere în masă, autentificare,
RBAC, tranziții de rol, camere, permisiuni per cameră, clasificarea detecției,
politica de fotografii).

Variabile de mediu recunoscute:

| Variabilă | Rol | Obligatorie |
|---|---|---|
| `ACCESS_CONTROL_DB_PATH` | locația fișierului SQLite | nu (implicit `backend/data/`) |
| `ACCESS_CONTROL_JWT_SECRET` | secretul de semnare a token-urilor, minim 32 de bytes | **da pe Raspberry Pi** |
| `ACCESS_CONTROL_CORS_ORIGINS` | originile permise, separate prin virgulă | nu (implicit localhost) |
| `ACCESS_CONTROL_MATCH_THRESHOLD` | pragul de similaritate cosinus | nu (implicit 0.5, **de calibrat**) |
| `ACCESS_CONTROL_BCRYPT_ROUNDS` | costul bcrypt; doar pentru teste | nu (implicit 12) |

## Frontend — implementat parțial, rulează pe iOS, Android și web

Frontendul este un proiect Expo cu React Native, React și TypeScript strict,
construit cu `expo-router` (rute reale, deci URL-uri utilizabile pe web) și
React Native Paper cu temă Material 3. Același cod rulează pe iPhone prin Expo
Go, pe Android și în browserul laptopului — cerința de demonstrație în fața
comisiei.

```powershell
cd C:\Users\bianc\Desktop\Licenta\frontend
npm run start
npm run web
```

Decizii de arhitectură aprobate de utilizatoare (nu luate unilateral):
`expo-router` pentru navigare, React Native Paper pentru interfață,
`expo-secure-store` pe telefon și `localStorage` pe web pentru token, și
**TanStack Query pentru stratul de date de server** (D4, 23 noiembrie 2026 —
vezi secțiunea „D4"). Nu mai există nicio decizie de arhitectură deschisă pe
frontend.

**Implementat**

| Zonă | Fișiere | Conținut |
|---|---|---|
| Contract API | `frontend/src/api/client.ts`, `types.ts` | client HTTP tipizat, exclusiv transport; recuperarea token-ului este injectată, deci alegerea stocării nu atinge acest fișier |
| Strat de date | `frontend/src/api/queryClient.ts` | un singur registru de chei, invalidare pe prefix, politică de reîncercare care nu reia un verdict al backendului, cache golit la deconectare |
| Sesiune și roluri | `frontend/src/auth/` | `AuthContext`, `SessionGate` (redirect la login), `RoleGate` (un `APP_USER` nu vede butoane care răspund 403), `storage.ts` |
| Autentificare | `frontend/app/login.tsx` | ecran de login pe baza `POST /api/auth/login` și `GET /api/auth/policy` |
| Jurnal | `frontend/app/(tabs)/journal.tsx`, `frontend/app/event/[id].tsx`, `frontend/src/journal/` | listă paginată prin `useInfiniteQuery`, bară de filtre, rând de eveniment, ecran de detaliu, ștergere cu invalidare pe prefix |
| Persoane | `frontend/app/(tabs)/people.tsx`, `frontend/app/person/` | listă, detaliu, adăugare, editare rol și zone așteptate, cele trei mutații |
| Camere | `frontend/app/(tabs)/cameras.tsx`, `frontend/app/camera/`, `frontend/src/cameras/` | listă cu numărul de persoane așteptate per zonă, înregistrare, editare, activare/dezactivare, ștergere cu blocajul vizibil înainte de apăsare, ultimele 5 evenimente ale camerei |
| Retenția jurnalului | `frontend/app/cleanup/`, `frontend/src/journal/useCleanup.ts` | ștergere în masă cu **previzualizare numărată de server**, acordare separată pentru cazul care șterge tot jurnalul, raportarea fișierelor foto rămase pe disc |
| Profil | `frontend/app/(tabs)/profile.tsx` | identitatea contului din `GET /api/auth/me` |

**Rămâne**: afișarea fotografiei de intrus (depinde de ruta `GET
/api/logs/{id}/snapshot`, care se implementează în Faza 3), înrolarea feței
(depinde de Etapa B a spike-ului și de o rută nouă de upload), build-ul APK, și
filtrul pe nivel de acțiune în jurnal („toate alertele" dintr-o apăsare, care
cere `status` repetabil în interogare, tradus în `IN (?,?,?)`).

Adresa backendului este configurabilă, nu scrisă fix în cod:
`EXPO_PUBLIC_API_URL` în `frontend/.env`, inlinată de Expo la build. Pe un
telefon fizic `127.0.0.1` este **telefonul**, nu laptopul, deci se folosește
adresa LAN a laptopului, iar backendul se pornește cu `--host 0.0.0.0` și cu
portul permis în firewall. `frontend/.env.example` documentează ambele cazuri.
Configurabilitatea este cerută de decizia D1: trecerea de la LAN la VPN
schimbă doar această variabilă, nu codul.

## Git și fișiere locale

- Rădăcina `.gitignore` exclude `backend/firebase_credentials.json`. Regula se
  păstrează chiar dacă Firebase a fost eliminat — costă nimic și previne o
  reintroducere accidentală.
- `frontend/.gitignore` exclude `node_modules`, artefactele Expo și fișiere locale de environment.
- Fișierele `.pyc`/`__pycache__` **nu mai sunt urmărite de Git** (verificat cu
  `git ls-files`, zero potriviri) și sunt acoperite de reguli în `.gitignore`.
- **Cheia de serviciu Google nu a ajuns niciodată pe GitHub.** Verificat pe
  3 noiembrie 2026: `backend/firebase_credentials.json` apare în două
  commit-uri (`f4c5f96`, `c5fe05e`), dar `git branch -a --contains` nu
  returnează nicio ramură și `git merge-base --is-ancestor f4c5f96 HEAD` iese
  cu cod 1 — commit-urile nu sunt accesibile din `main` și nici din
  `origin/main`. Trăiesc exclusiv pe refs locale
  `refs/agents/<sesiune>/checkpoints/turn/*`, iar `git push` trimite doar
  `refs/heads/*`. Blob-ul a rămas în object store-ul local; cheia fiind
  revocată, nu mai are valoare. Ștergerea acelor refs plus `git gc` ar elimina
  și copia locală, cu prețul pierderii istoricului de checkpoint-uri al
  sesiunilor respective.
- `README.md` conține momentan doar titlul proiectului.
- Existența fișierelor în director nu înseamnă că sunt deja în Git; verifică `git status` și fă commit doar după ce ai exclus credențialele.
- Rădăcina `.gitignore` exclude, pe lângă credențiale: `.venv-ai/` (regula
  `.venv/` **nu** o acoperă — potrivește un folder numit exact `.venv`, nu
  orice nume care începe așa), `/spike/models/` (38 MB de greutăți
  descărcabile oricând de `spike/download_models.py`) și `/spike/faces/`.
  Ultima e cea serioasă: imaginile faciale sunt date biometrice personale, nu
  se comit niciodată și există doar pe această mașină, pe durata
  experimentului. E aceeași garanție pe care o face aplicația când aruncă
  fotografia după calcularea embedding-ului, și exact ce descrie capitolul
  GDPR.
- La 23 noiembrie 2026, commit-ul `bbcd3b5` („Frontend and log updates") a
  adus în Git jurnalul complet și ecranele de persoane. **După el există lucru
  necommitat**: migrarea la TanStack Query (17 fișiere modificate, 2 șterse),
  ecranele de camere (7 fișiere noi), cele 8 teste noi de camere, și folderul
  `spike/`. Commit-ul îl face utilizatoarea.

## Stadiul pe faze

| Fază | Stare | Detalii |
|---|---|---|
| 1. Backend și DB | Funcțional și securizat | FastAPI pe straturi, JWT + bcrypt, RBAC aplicat prin dependențe, izolare multi-tenant din token, entitate `cameras` cu permisiuni validate, clasificare fail-loud cu prag și cache de whitelist, jurnal paginat cu ștergere în masă și invariant de coerență, migrări versionate (**schema 5**). **Nicio rută nu mai întoarce rândul brut din repository** (reparat 24 noiembrie 2026). **Retenția fotografiilor implementată și aplicată de un măturător (D5)**, cu gardă de cale. API `Edge AI Surveillance API`, 22 de rute, **130 teste automate, toate trec**. **Rămâne de validat pe Raspberry Pi** (restart, offline, wheel-uri ARM64). |
| 2. Frontend Expo | Aproape complet | `expo-router` + React Native Paper + temă Material 3, client HTTP tipizat, **TanStack Query ca strat de date (D4)**, stocare token (SecureStore pe telefon, localStorage pe web), gărzi de sesiune și de rol aplicate atât în rută cât și în ecran. Ecrane gata: autentificare, jurnal cu filtre și paginare, detaliu eveniment, persoane (listă, detaliu, adăugare, editare rol și zone), **camere (CRUD complet)**, **retenția jurnalului cu previzualizare**, profil. Rulează pe iOS, Android și browser din același cod. Rămân doar lucruri care depind de Faza 3: afișarea fotografiei de intrus și înrolarea feței. Plus build-ul APK și filtrul pe nivel de acțiune. |
| 3. AI și hardware | Începută — spike Etapa A validat pe laptop | **Lanțul detecție -> aliniere 112×112×3 -> embedding -> cosinus funcționează**, verificat pe laptop cu YuNet + SFace în `.venv-ai`; utilizatoarea a confirmat separarea între fața proprie și altă persoană. Metrica de selecție a cadrului (`pose_from_landmarks`, `frame_quality`) e implementată și verificată pe geometrie construită, gata de reutilizat de urmăritor. Nu există încă: Tiny-ResNet/PyTorch (Etapa B), buclă de captură continuă, GPIO, baseline măsurat pe Pi. Include deciziile D1 (Tailscale/WireGuard) și D2 (fotografie doar pentru persoană neidentificată), calibrarea pragului, buzzer-ul pe GPIO, modulul RTC, și agregarea detecțiilor consecutive într-un singur eveniment. |
| 4. Optimizări C/C++ | Neîncepută | Nu există încă extensie Cython/C++, IM2COL pe blocuri, cache blocking, NEON sau layer fusion. Baza științifică e însă identificată precis, inclusiv codul sursă al autorilor (PyDTNN, GPL v3) — vezi secțiunea „Baza științifică". |

## Lipsuri cunoscute în Faza 1

> Această secțiune acoperă doar Faza 1. Registrul complet al punctelor deschise
> pe tot proiectul — decizii care așteaptă utilizatoarea, măsurători lipsă și
> limitări acceptate — este secțiunea „Puncte deschise". Punctele 1, 2, 3, 4, 5
> și 6 de mai jos apar acolo ca C6, A3, B3, C7, C4 și C8; la actualizare se
> modifică ambele locuri.

Rezolvate: autentificarea, aplicarea RBAC, `response_model` (scurgerea
`embedding`), paginarea jurnalului, CORS restrâns, semantica `UserUpdate`
(`exclude_unset`), entitatea `cameras` cu validarea permisiunilor,
endpointul de detecție fail-loud, ștergerea în masă a jurnalului cu gărzile
ei, invariantul de coerență status/identitate, curățarea fișierelor `.pyc` din
Git, și **revocarea cheii de serviciu Google împreună cu ștergerea proiectului
Firebase** (3 noiembrie 2026, de către utilizatoare). Rămân, în ordinea
dependențelor:

1. **`HTTPException` este ridicat în straturile service pentru utilizatori,
   camere și jurnal.** `DetectionService` este deja transport-agnostic (nu
   ridică excepții HTTP), dar celelalte servicii nu sunt. Traducerea în HTTP ar
   trebui făcută prin excepții de domeniu și `exception_handler` în `main.py`.
2. **Embedding-ul nu are `embedding_dim` și `model_version`.** La înlocuirea
   inferenței PyTorch cu nucleul NEON trebuie demonstrat că ambele produc
   vectori comparabili; fără coloană de versiune nu se pot distinge
   embedding-urile vechi de cele curente. `find_best_match` ignoră deja
   vectorii de dimensiune incompatibilă, dar nu poate deosebi două modele cu
   aceeași dimensiune. Formatul JSON text forțează și o parsare per rând la
   încărcarea cache-ului, ceea ce contează pe o placă cu memorie constrânsă.
3. **Pragul de similaritate nu este calibrat.** Valoarea implicită 0.5 este un
   punct de pornire, nu o valoare de securitate. Calibrarea cu FAR/FRR
   raportate este o cerință a Fazei 3.
4. **Politica de retenție are mecanismul, nu are automatizarea.**
   `DELETE /api/logs/?before=...` face ștergerea cerută de D2, dar nimic nu o
   apelează periodic, iar ruta de servire a imaginii
   (`GET /api/logs/{id}/snapshot`, doar ADMIN) nu există. Ștergerea rândului
   nu șterge încă JPEG-ul de pe disc — răspunsul raportează câte rânduri
   șterse aveau fotografie exact ca să nu se producă fișiere orfane în
   necunoștință. Se implementează împreună cu captura reală, în Faza 3.
5. **Ruta `/api/detection/evaluate` nu are autentificare de mașină.** Cere
   rolul ADMIN, adică o identitate de om. Un nod de cameră separat are nevoie
   de un token de dispozitiv, revocabil independent.
6. **Nimic nu a fost validat pe Raspberry Pi**: persistență după restart,
   funcționare fără internet, disponibilitatea wheel-urilor pe ARM64.

## Plan: persistență locală și operare offline

### Decizia de arhitectură

Pentru cerința strictă „zero-cloud”, Raspberry Pi-ul trebuie să poată citi și scrie datele de acces fără Firebase sau internet. Decizia pentru acest proiect este SQLite local ca sursă principală de adevăr. SQLite face parte din biblioteca standard Python (`sqlite3`), nu cere un server separat și este potrivit pentru dimensiunea redusă a bazei de date a proiectului. Un prim backend local a fost implementat și poate fi dezvoltat pe calculator înainte să existe hardware.

Firebase/Firestore nu trebuie apelat în fluxul normal de verificare a accesului. O sincronizare opțională cu un serviciu la distanță ar fi o funcționalitate separată, ulterioară, și ar contrazice o interpretare strictă zero-cloud dacă devine necesară pentru funcționare.

### Etapa 1 — stabilește datele păstrate local

Definește schema SQLite pentru:

- **users**: ID stabil, `hub_id`, nume, rol, acces la aplicație, email, camere permise, embedding-ul facial și metadatele modelului (versiune și dimensiune).
- **logs**: ID, `hub_id`, cameră, persoană (poate lipsi, pentru o față neidentificată), nume, rezultat (`status`, din vocabularul `DetectionReason`) și timestamp UTC.

Păstrează embedding-urile într-un format binar compact sau într-un format serializat cu versiunea/dimensiunea explicită; alege reprezentarea după ce este stabilit formatul numeric folosit de model. Imaginile faciale brute nu se salvează, cu o singură excepție stabilită prin decizia D2: evenimentele `INTRUDER` și `EMPTY_WHITELIST`, adică exact cele în care persoana nu a fost identificată, cu retenție limitată și servire doar către `ADMIN` autentificat.

Adaugă indecși pentru interogările folosite, cel puțin după `hub_id`, `user_id` și timestamp-ul logurilor. Activează cheile externe și definește clar ce se întâmplă cu logurile la ștergerea unui utilizator (de exemplu, păstrarea istoricului cu `user_id` nul sau un identificator istoric).

### Etapa 2 — separă accesul la date de Firestore

Păstrează contractele routerelor și serviciilor, dar înlocuiește repository-urile Firestore cu repository-uri SQLite. Configurează calea bazei de date printr-o setare de aplicație, cu o locație persistentă pe Raspberry Pi; nu o ține într-un director temporar și nu presupune că directorul curent al procesului este rădăcina proiectului.

Inițializează schema printr-o migrare explicită la pornire sau printr-o comandă administrativă. Folosește tranzacții pentru operațiile care trebuie să fie atomice. Nu schimba API-ul frontendului fără motiv: rutele curente pentru whitelist și loguri pot continua să existe, deși backendul își schimbă implementarea de persistență.

### Etapa 3 — migrarea datelor din Firestore: nu mai este aplicabilă

Etapa a devenit inutilă. Proiectul Firebase a fost **șters complet** și cheia
de serviciu **revocată** pe 3 noiembrie 2026, deci nu mai există date de
importat și nicio credențială de pus pe dispozitiv. Secțiunea se păstrează doar
ca urmă a deciziei; nu se implementează nimic aici.

### Etapa 4 — verifică CRUD-ul și funcționarea fără rețea

Adaugă teste automate pentru:

1. Inițializarea bazei și migrarea unei baze goale.
2. Crearea, listarea, citirea, actualizarea și ștergerea utilizatorilor.
3. Crearea/listarea/ștergerea logurilor și filtrele pentru hub/cameră/utilizator.
4. Validarea rolurilor și stărilor, răspunsurile 404/400 și persistarea după repornirea procesului.
5. Două cereri concurente și înregistrarea atomică a rezultatului de acces.

Testul de acceptanță offline: oprește backendul, dezactivează rețeaua, pornește-l din nou pe dispozitiv și demonstrează că API-ul poate adăuga/citi utilizatori și scrie/citi loguri. Repornește serviciul și verifică faptul că datele încă există.

### Etapa 5 — conectează recunoașterea facială la datele locale

În faza AI, încarcă embeddings autorizate din SQLite (sau dintr-un cache reîmprospătat din SQLite) și efectuează compararea cosine similarity local. Calibrează și documentează pragul folosind date de test; nu presupune că orice prag implicit este suficient pentru securitatea accesului.

Scrie rezultatul fiecărei detecții în jurnalul SQLite, inclusiv pentru fețele neidentificate. Comandă buzzer-ul numai după o clasificare locală validă și păstrează comportamentul **fail-loud** când baza, camera sau modelul nu sunt disponibile: alertă de defect, niciodată tăcere (decizia D3).

### Etapa 6 — backup și operare

Documentează locația bazei, backup-ul, restaurarea și migrarea versiunilor de schemă. Folosește permisiuni de sistem de operare restrictive pentru fișierul SQLite și backup-uri. Verifică spațiul disponibil și comportamentul la oprire neașteptată. WAL poate fi evaluat pentru acces concurent, dar trebuie folosit împreună cu backup corect (nu copia doar fișierul principal cât timp baza este activă).

### Sincronizarea cu Firebase — abandonată definitiv

Nu se implementează. Proiectul Firebase a fost șters și cheia revocată, iar
obiectivul rămâne strict zero-cloud: decizia de clasificare, jurnalul și
alerta locală nu au voie să depindă de un serviciu extern. Dacă vreodată s-ar
cere replicare în cloud, ea ar fi un strat separat (coadă outbox locală cu
ID-uri de operații stabile, retry cu backoff, idempotency, politică explicită
de conflicte), niciodată pe calea de decizie — dar ar contrazice obiectivul
declarat al lucrării.

## Puncte deschise — stare la 23 noiembrie 2026

Separate în trei categorii, pentru că nu se rezolvă la fel.

### A. Decizii care așteaptă utilizatoarea

| # | Decizie | De ce blochează | Când trebuie luată |
|---|---|---|---|
| ~~A1~~ | **DECIS (24 noiembrie 2026): greutăți preantrenate, fără antrenare proprie.** Se modifică exclusiv partea de inferență. Contribuția e optimizarea de nivel jos, nu antrenarea — ceea ce e consecvent cu lucrarea de referință, care e despre CONVGEMM și micro-kernele. Rămâne de ales modelul concret din familia ResNet cu convoluții standard (ArcFace / IResNet din InsightFace e candidatul), dar direcția nu mai e deschisă | — | închis |
| A2 | **Un șablon per persoană sau mai multe** (3-5 vectori din unghiuri diferite, potrivire pe maxim) | Reduce respingerile false observate la profil; crește ușor FAR; schimbă coloana `embedding` și `matching.py` | Faza 3. Dacă se face, se combină cu A3 într-o singură migrare |
| A4 | **Perioada de retenție pentru fotografia unei persoane identificate: 24 de ore sau 7 zile** (decizia D5) | Nu blochează cod — e deja variabilă de mediu `SNAPSHOT_RETENTION_HOURS_IDENTIFIED`, implicit 24. Blochează ce se scrie în lucrare și în informarea persoanei vizate | Înainte de instalarea pe Pi |
| A5 | **Checkpoint-ul exact ArcFace / IResNet** | Baseline-ul de pe Pi trebuie măsurat cu exact modelul reimplementat în C++; schimbarea la jumătate invalidează toate măsurătorile | Înainte de Etapa B |
| A3 | **`embedding_dim` și `model_version`** pe persoană | Obligatoriu înainte de Faza 4: trebuie distinși vectorii produși de PyTorch de cei produși de nucleul NEON. `find_best_match` ignoră deja dimensiunile incompatibile, dar nu poate deosebi două modele cu aceeași dimensiune | Înainte de Faza 3 |
| A4 | **Vederea pe timp de noapte** | O cameră normală nu vede noaptea; NoIR + iluminator IR degradează acuratețea, modelul fiind antrenat pe lumină vizibilă | **Înainte de a comanda camera** |
| A5 | **Amplasarea fizică a camerei** | La 3-4 m o față are 60-100 px, sub cei 112 px pe care modelul îi cere. Se rezolvă prin montare mai aproape de punctul de trecere sau lentilă cu unghi mai îngust | Înainte de a comanda hardware |
| A6 | **Cât cod se preia din PyDTNN** | GPL v3: cod copiat face codul derivat GPL. Inspirația din abordare nu obligă | Începutul Fazei 4 |

### B. Măsurători care lipsesc

| # | Ce | De ce contează |
|---|---|---|
| B1 | **Prăpastia dintre cosinusul cadrelor acceptate și al celor respinse**, din sumarul `face_live.py` | Spune dacă selecția celui mai bun cadru își merită codul. Fără prăpastie, proxy-ul geometric nu prezice recunoașterea și trebuie înlocuit. Scriptul o raportează; cifrele încă nu au fost rulate |
| B2 | **Cel mai mic cosinus obținut fiind tot aceeași persoană** | E riscul de respingere falsă — persoana cunoscută declarată intrus |
| B3 | **Pragul calibrat cu FAR/FRR raportate** | 0.5 în backend și 0.363 al SFace sunt puncte de pornire, nu valori de securitate |
| B4 | **Baseline pe Raspberry Pi**: RAM, latență per etapă, FPS, throttling termic | Fără el Faza 4 nu are cu ce să se compare. Se măsoară **fără** previzualizare și **fără** scriere de fotografii |
| B5 | **`m_c`, `n_c`, `k_c` pentru Cortex-A72** (L1d 32 KB, L2 1 MB) | Constantele autorilor sunt pentru Carmel și A57; se rederivă, nu se copiază |
| B6 | **Blocul de registre al micro-kernelului lor** (dacă e 8×8) | Neverificat în text; valoarea pentru A72 se derivă din numărul de registre NEON |

### C. Limitări acceptate, de documentat în lucrare

| # | Limitare | Model de atac / impact |
|---|---|---|
| C1 | **Fără detecție de viață** | O fotografie a unei persoane înrolate face hub-ul să scrie `KNOWN` în loc de `INTRUDER` — alerta e suprimată. Mitigarea ar cere senzor de adâncime sau IR activ, în afara scopului. Atenuare: rândul de jurnal rămâne |
| C2 | **Recunoaștere doar aproape frontală** | Refuzul la profil e corect, nu defect. Compensat arhitectural prin selecția celui mai bun cadru dintr-o trecere |
| C3 | **Blur de mișcare în lumină slabă** | Produce un vector fără sens, fără nicio eroare detectabilă din cod. Se rezolvă prin expunere limitată și lumină, nu prin optimizare |
| C4 | **`/api/detection/evaluate` cere rol ADMIN**, adică identitate de om | Un nod de cameră separat are nevoie de token de dispozitiv, revocabil independent |
| ~~C5~~ | **REPARAT (24 noiembrie 2026).** Ruta de simulare întorcea rândul brut. Reparând-o s-a găsit **a doua scurgere de aceeași natură**: `POST /api/logs/` nu avea nici el `response_model`. Ambele trec acum prin `LogEntity.from_row`, care elimină `snapshot_path` și derivă `has_snapshot`. `DELETE /api/logs/` a primit `PurgeResult` tipizat. Patru teste noi afirmă că **câmpul e absent**, nu că valoarea e nulă — o garanție care ține doar cât timp o coloană e goală nu e o garanție | închis |
| C6 | **`HTTPException` în straturile service** pentru utilizatori, camere și jurnal | `DetectionService` e deja transport-agnostic; celelalte nu, deci nu sunt apelabile curat din bucla de pe Pi |
| C7 | **Retenția are acum mecanism ȘI interfață, dar nu automatizare** | `DELETE /api/logs/?before=...` există, iar ecranul `/cleanup` (24 noiembrie 2026) o expune cu previzualizare numărată de server. Rămâne: nimic nu o apelează periodic, `GET /api/logs/{id}/snapshot` nu există, și **ștergerea rândului nu șterge JPEG-ul** — răspunsul raportează câte rânduri șterse aveau fotografie exact ca să nu se descopere mai târziu |
| C8 | **Nimic nu e validat pe Raspberry Pi** | Persistență după restart, funcționare fără internet, wheel-uri ARM64 |

## Următorii pași recomandați

Ordinea respectă dependențele reale, nu preferințele. Punctele 1 și 2 din
versiunea anterioară (ecranul de retenție și repararea C5) sunt **făcute**.

1. **Etapa B a spike-ului**, deblocată de decizia A1: model din familia ResNet
   cu greutăți preantrenate (ArcFace / IResNet), convoluții standard 3×3,
   încărcat în PyTorch; cronometrare pe etape; și **salvarea vectorilor de
   referință în fișier**. Fără ei, Faza 4 nu are cu ce demonstra echivalența
   numerică a nucleului C++/NEON, iar „e de 6 ori mai rapid" nu valorează
   nimic dacă rezultatul diferă.
2. **A3** (`embedding_dim`, `model_version`), combinat cu A2 dacă se aprobă.
3. **Înrolarea feței**: rută nouă de upload de imagine în backend (astăzi
   `POST /api/whitelist/` primește vectorul direct), apoi ecranul.
4. **C6**: excepții de domeniu în loc de `HTTPException`, ca întregul strat
   service să fie apelabil din bucla Edge AI.
5. **Setup Raspberry Pi și validarea C8**: persistență după restart, offline,
   `ACCESS_CONTROL_JWT_SECRET` ca variabilă de mediu a serviciului.
6. **Pipeline-ul AI complet pe Pi**, în trei etape: poartă de mișcare (diferență
   de cadre pe imagine redusă la gri, 2-5 ms, rulează la rata completă) ->
   detecție de față doar pe cadrele cu mișcare -> embedding doar pe cadrul cu
   `frame_quality` maxim per persoană urmărită. Etapa 3 rezolvă din design
   problema celor 300 de detecții identice: o persoană = o urmărire = un
   eveniment.
7. **Baseline-ul B4**, înainte de orice linie de C/C++.
8. **Calibrarea pragului B3** cu FAR/FRR raportate.
9. **Faza 4**, în ordinea din specificație: punte Cython -> port C++ naiv cu
   echivalență dovedită -> IM2COL pe blocuri -> cache blocking (B5) ->
   micro-kernel NEON (B6) -> fuziune BN+ReLU -> campanie de măsurători.

Regulă de întreținere: acest document se actualizează după fiecare etapă.
Este singura apărare împotriva pierderii contextului între sesiuni de lucru
cu unelte diferite.

---

## Sesiune 30 noiembrie 2026 — Raspberry Pi cumpărat și configurat

Placa a sosit mai repede decât o cere planul (lucrul curent e în Faza 2), dar
setarea ei nu depinde de nimic din cod, deci s-a făcut acum. C8 nu mai e blocat
de lipsa hardware-ului.

### Ce s-a făcut

Raspberry Pi OS **Lite 64-bit** (Debian Trixie) scris pe card de 32 GB cu
Raspberry Pi Imager, cu WiFi și SSH preconfigurate din *Edit Settings*.
Hostname `pi-hub-001`, utilizator `pi`. Acces **headless**: nici monitor, nici
tastatură, nici cablu către laptop — doar `ssh pi@pi-hub-001.local` prin
routerul propriu. `Raspberry Pi Connect` lăsat dezactivat intenționat (serviciu
de acces prin cloud-ul Raspberry Pi, contrar premisei zero-cloud, plus proces
în fundal care consumă RAM).

Varianta Lite, nu Desktop: interfața grafică ar consuma 400-500 MB RAM pentru
nimeni, iar procesele ei de fundal ar polua măsurătorile de latență.

### Specificațiile reale ale plăcii

Citite de pe placă, nu din fișa tehnică:

| Element | Valoare | Sursă |
|---|---|---|
| Placă | Raspberry Pi 4 Model B **rev 1.2** | cod de revizie `c03112` |
| Memorie | **4 GB** | nibble-ul `c`; `free -h` = `3.7Gi` |
| SoC | BCM2711, 4 × Cortex-A72 @ 1.5 GHz | `/proc/cpuinfo` |
| Producător | Sony UK | nibble de producător `0` |

Cum se decodează codul de revizie pentru Pi 4 B: prima literă e memoria
(`a` = 1 GB, `b` = 2 GB, `c` = 4 GB, `d` = 8 GB), ultima cifră e revizia
hardware (`1` = rev 1.1, `2` = rev 1.2 ș.a.m.d.). Rev 1.2 e relevant: defectul
de proiectare al portului USB-C din primul lot (rev 1.1 nu recunoaște cabluri
e-marked) **nu** afectează această placă.

### Măsurători de pornire

```
vcgencmd get_throttled   -> 0x0   (înainte)
stress-ng --cpu 4 --timeout 120s
vcgencmd get_throttled   -> 0x0   (după)
vcgencmd measure_temp    -> 74.0'C
```

Două concluzii:

1. **Alimentarea e suficientă cu încărcătorul existent.** `0x0` înainte și
   după înseamnă zero undervoltage sub sarcină reală; sursa oficială de 15 W nu
   a fost necesară. Se reverifică după conectarea camerei USB (+200-500 mA).
2. **Răcirea activă e obligatorie.** 74 °C după doar două minute, pe placă
   goală, cu praguri de throttling la 80 °C (soft) și 85 °C (hard). Două minute
   nu e nici măcar regim termic stabilizat. La inferență continuă placa va intra
   sigur în throttling, iar atunci frecvența scade silențios — fără eroare, fără
   mesaj în jurnal — și baseline-ul nu mai e comparabil cu versiunea optimizată.
   Devine punctul B7 în registrul de măsurători.

### Decizie: măsurătorile rulează pe 4 GB nativ

Varianta de a limita artificial memoria la 2 GB prin `total_mem=2048` a fost
evaluată și **respinsă ca configurație de lucru**. Motive:

- Trei din patru optimizări ale Fazei 4 nu depind de cantitatea de RAM: cache
  blocking depinde de L1/L2, micro-kernelul de registrele NEON, fuziunea de
  traficul între nivelele de cache.
- La 2 GB cu PyTorch încărcat apare risc de paginare pe cardul microSD, exact
  în baseline, ceea ce ar polua măsurătoarea de referință.
- Metrica de memorie corectă e **peak RSS măsurat**, nu absența unui OOM, și se
  măsoară identic la orice cantitate de RAM.

În lucrare platforma se declară ca **4 GB**; nu se mai scrie 2 GB nicăieri.
Experimentul de control la 2 GB se face **o singură dată, la finalul Fazei 4**
(punctul B8), ca afirmația „rulează și pe varianta de 2 GB" să fie un rezultat
măsurat și nu o deducție.

### Corecție de argumentație: OOM-ul nu era un argument valid

Până acum documentul susținea că IM2COL pe blocuri previne un OOM pe Pi.
Afirmația nu se susține la dimensiunile acestui proiect. Pentru intrare
112×112×3 și batch 1, cel mai mare strat dă
`(3·3·64) × (112·112) × 4 B ≈ 28.9 MB`. Lucrarea de referință raportează
presiune de memorie pentru ResNet-50 la 224×224 cu batch-uri mari, unde
matricea ajunge la sute de MB per strat.

Argumentul de memorie corect, și mai puternic fiindcă e cuantificabil:
**eliminarea runtime-ului Python + PyTorch**, care ocupă singur 400-700 MB RSS,
înlocuit cu un motor C++ de ordinul a 20-50 MB. Se raportează ca reducere
măsurată de amprentă. Corecția a fost propagată în
`docs/08-optimizare-faza4.md`.

### Obiecția „nu are sens fără GPU"

Ridicată la facultate. Răspunsul, de pus în capitolul de motivație:

Pi 4 **are** un GPU — VideoCore VI la 500 MHz — dar nu e utilizabil pentru
inferență: nu există backend pentru el în niciun framework de deep learning
(CUDA și cuDNN sunt NVIDIA, OpenCL pe VideoCore e un proiect comunitar
incomplet), memoria e partajată cu CPU-ul pe o magistrală LPDDR4 de ~6.4 GB/s,
iar pentru batch 1 overhead-ul de lansare a kernel-ului domină timpul de calcul.

Aritmetica decisivă: 4 × Cortex-A72 cu FMLA NEON pe 4 × fp32 dau
`8 FLOP/ciclu × 1.5 GHz × 4 = 48 GFLOPS` vârf teoretic, adică **același ordin
de mărime cu GPU-ul plăcii**, dar cu stivă software existentă. Pe Pi 4,
inferența CPU+NEON bate practic GPU-ul pentru rețele mici.

Deci absența unui accelerator utilizabil nu invalidează lucrarea — e **premisa**
ei, și e reprezentativă pentru clasa dispozitivelor edge comerciale (camere de
supraveghere, controlere industriale, terminale de acces), toate pe ARM
Cortex-A cu NEON. Aceleași tehnici stau în ARM Compute Library, XNNPACK,
oneDNN și ggml/llama.cpp.

Pentru întrebarea „de ce nu un Coral TPU / NPU": accelerator cu funcție fixă,
impune cuantizare int8, și nu permite studierea optimizărilor la nivel de
kernel. Scopul lucrării e să arate **cum** se obține performanța.

### Extensie de metodologie: regimul termic ca rezultat

Optimizările reduc numărul de accese la DRAM, iar un acces la DRAM costă cu
două ordine de mărime mai multă energie decât o operație în registru. Deci
motorul C++ va fi nu doar mai rapid, ci **mai rece la același FPS**. Se adaugă
două scenarii de raportare: la saturație (FPS, temperatură stabilizată, timp
până la throttling) și la FPS fix (nuclee necesare, utilizare CPU, temperatură,
energie per inferență).

Scenariul la FPS fix e cel relevant pentru un dispozitiv care stă 24/7 într-o
casetă neventilată, și e o contribuție proprie: lucrarea de referință
raportează performanță aritmetică, nu comportament termic pe platformă
constrânsă. Măsurarea energiei cere un wattmetru USB-C în linie (~50 lei,
punctul B9).

### Operarea plăcii

Nu se scoate niciodată direct din priză — `sudo poweroff`, se așteaptă până
LED-ul verde nu mai clipește, abia apoi se deconectează. Pi-ul nu are buton de
pornire: se pornește băgând alimentatorul. Consum 2-3 W inactiv, 6-7 W la
inferență pe 4 nuclee, adică 5-7 lei/lună la 24/7.

Două măsuri de igienă operațională:

1. **Imagine de rezervă a cardului** după ce configurarea e completă (Win32
   Disk Imager, opțiunea *Read*). Cardurile microSD mor din scrieri repetate;
   fără imagine, o defecțiune costă o zi de reinstalare.
2. **Nicio scriere de log în bucla de inferență.** La 24/7, un fișier de log
   scris per cadru omoară cardul în câteva săptămâni. Jurnalul merge în SQLite,
   pe disc se scriu doar erori; pentru debug, `log2ram`.

### Lista de cumpărături rămasă

Reconfirmat de utilizatoare pe 30 noiembrie 2026: **decizia D3 rămâne în
vigoare.** Nu se face încuietoare. Produsul este lanțul cameră -> inferență
locală -> jurnal -> notificare, cu buzzer pe GPIO ca actuator fizic. Dacă
proiectul e gata înainte de termen, încuietoarea poate fi adăugată ca extensie
opțională — dar nu intră în planul de lucru și nu se cumpără nimic pentru ea.

Obligatoriu acum: **răcire activă cu ventilator** (carcasă tip Armor sau ICE
Tower), 40-70 lei — condiție de validitate pentru B4 și B7. Este singura piesă
care blochează ceva.

Pentru Faza 3:

| Piesă | Preț aprox. | Stare |
|---|---|---|
| Buzzer activ 5 V + tranzistor NPN (BC547/2N2222) + rezistență 1 kΩ | 10-15 lei | actuatorul din D3 |
| LED + rezistență 220 Ω + breadboard mic | 10-15 lei | primul test de GPIO se face pe LED |
| Fire jumper mamă-mamă, set 40 buc | 8-12 lei | — |
| Modul RTC DS3231 | 15-25 lei | mai important după D3: jurnalul cu timestamp e singurul produs al sistemului |
| Cameră | 110-250 lei | **blocat de A4 și A5** — nu se comandă încă |

Camera nu se comandă până nu sunt luate deciziile A4 (vedere pe timp de noapte)
și A5 (amplasare fizică; la 3-4 m o față are 60-100 px, sub cei 112 px pe care
modelul îi cere). Preferința tehnică consemnată la D3 este **modulul CSI
oficial**, nu o cameră USB: CSI trece prin ISP-ul hardware și dă pixeli gata de
folosit, în timp ce o cameră USB cu MJPEG cere decodare JPEG pe CPU la fiecare
cadru — cost care s-ar amesteca exact în măsurătoarea de inferență.

Opțional: wattmetru USB-C în linie (~50 lei) pentru punctul B9.

**Nu se cumpără:** yală electromagnetică, alimentator de 12 V, modul releu
pentru încuietoare (eliminate prin D3, împreună cu riscul electric asociat);
micro-HDMI, tastatură, mouse (se lucrează headless); senzor DHT11 (nu e în
arhitectură); **a doua cameră fizică** — pentru demonstrația multi-cameră se
folosește telefonul ca sursă RTSP, al doilea `camera_id`, cost zero, și
demonstrează mai bine că pipeline-ul e hardware-agnostic.

### Regula electrică pentru buzzer

Fără încuietoare dispare circuitul de 12 V, deci și clasa de riscuri asociată.
Rămâne o singură precauție: **un pin GPIO dă maxim ~16 mA, iar toți pinii
împreună ~50 mA.** Un buzzer activ trage mai mult, deci nu se leagă direct pe
pin — se comandă prin tranzistor NPN cu rezistență de bază de 1 kΩ, alimentat
din linia de 5 V a plăcii.

Primul cod de GPIO se testează pe LED, nu pe buzzer: un bug în logica de pini
cu un LED înseamnă un LED care nu se aprinde, același bug cu sarcină legată
direct pe pin poate însemna pin ars.

### Decizie A7: fără vedere pe timp de noapte (30 noiembrie 2026)

Utilizatoarea a decis: **nu se face vedere pe timp de noapte.** Nu se cumpără
cameră NoIR, nu se montează iluminator IR. Alternativa respinsă implicit era
NoIR + IR activ, care vede în întuneric dar degradează acuratețea, modelul
fiind antrenat pe lumină vizibilă.

Camera cumpărată: **Logitech C270**, 89,99 lei pe eMAG. Criteriile care au
decis-o, în ordine: UVC (merge identic pe Windows pentru dezvoltare și pe Linux
pe Pi), **YUYV necomprimat la 640×480/30 fps** (fără decodare JPEG pe CPU, deci
captura nu contaminează măsurătoarea de inferență), focus fix (autofocus-ul
introduce variație de latență și cadre neclare exact la trecere), și controale
de expunere în V4L2. Modelele mai scumpe din aceeași gamă (Brio 100/105, C920)
sunt **mai slabe pentru acest proiect**, nu mai bune: au autofocus, iar
rezoluția mai mare nu aduce nimic când modelul cere o față de 112×112 px.

Revizuire a unei preferințe anterioare: documentul consemna modulul CSI
oficial ca preferat, motivat prin costul decodării JPEG al camerelor USB.
Motivarea era corectă, dar **obiecția dispare dacă se forțează YUYV la
640×480** — nu mai există JPEG de decodat. Iar argumentul decisiv e
arhitectural: Pi 4 are un singur port CSI, iar arhitectura e multi-cameră, deci
cel puțin o cameră USB e inevitabilă. Combinația de lucru: C270 ca `camera_id`
principal, telefonul ca sursă RTSP pentru al doilea — cost zero și demonstrează
că pipeline-ul e hardware-agnostic.

#### Consecința care trebuie tratată, nu doar documentată

A7 creează o **gaură de tăcere**, nu doar o limitare de performanță. Pe
întuneric camera dă cadre aproape negre, detectorul nu găsește nicio față, deci
nu se scrie niciun eveniment. Sistemul nu poate deosebi „nu e nimeni" de „nu
văd nimic" — iar tăcerea e exact ce principiul *fail-loud* din D3 interzice.
Fără încuietoare, singurul produs al sistemului e jurnalul plus notificarea,
deci o fereastră nocturnă în care nu se produce nimic e un gol în chiar
funcția pentru care există sistemul.

Mitigarea recomandată, ieftină și fără hardware nou: o **gardă de luminanță**
pe cadrul capturat. Media canalului de gri sub un prag calibrat -> se emite un
eveniment `DEGRADED` și o notificare de tipul „camera nu vede", exact ca
alertele de defect existente. Costă câteva zeci de linii în poarta de mișcare,
păstrează principiul fail-loud intact, și transformă o limitare ascunsă într-o
stare declarată. Intră în Faza 3, în aceeași buclă cu poarta de mișcare.
Înregistrată ca C11.

#### Defect de documentație găsit

Secțiunea „Puncte deschise — stare la 23 noiembrie 2026" din acest jurnal are
**identificatori duplicați**: A4 și A5 apar fiecare de două ori (A4 = retenția
fotografiei și A4 = vederea pe timp de noapte; A5 = checkpoint-ul ArcFace și
A5 = amplasarea camerei). Identificatorii trebuie să fie stabili, ca să poată
fi citați din lucrare, deci coliziunea le făcea necitabile.

Rezolvat în `docs/10-puncte-deschise.md`, care e referința canonică: vederea pe
timp de noapte a primit **A7** (acum închis), amplasarea camerei a primit
**A8** (încă deschis), iar preluarea de cod din PyDTNN a primit **A6**, care
lipsea din `docs/`. Tabelul din jurnal nu se rescrie — jurnalul e cronologic
și păstrează ce s-a scris atunci; pentru ids se citește `docs/`.


---

## Sesiune 30 noiembrie 2026 (continuare) — cele patru goluri de frontend

Inventar făcut pe repo, nu din memorie: ecranele Fazei 2 erau practic toate
scrise, iar ce rămânea nu erau „mai multe ecrane", ci patru goluri — trei
dintre ele defecte latente care apar abia pe telefon sau pe Pi, niciodată pe
laptop. Toate reparate, **144 de teste backend trec** (de la 130), `tsc` curat,
bundle-ul web se construiește.

### 1. Ruta de imagine și afișarea ei

`GET /api/logs/{doc_id}/snapshot` nu exista, deși frontendul consuma deja
`has_snapshot` ca indicator. Acum singura cale pe care o față iese din hub.

**Nu are regulă proprie de acces** — refolosește verificarea evenimentului.
Consecința e exact politica dorită, fără a o scrie de două ori: un rând
`INTRUDER` nu poartă `user_id`, iar un `APP_USER` e restrâns la rânduri cu
propriul id, deci fotografia unui necunoscut e ADMIN-only automat. Ce poate
citi un `APP_USER` e propria față, adică accesul la care persoana vizată are
oricum dreptul.

Patru gărzi, fiecare pentru alt mod de a greși:

- **Accesul se verifică înaintea atingerii discului.** Invers, timpul de
  răspuns ar diferi între „nu există" și „nu e al tău" — oracol de existență
  pentru id-urile altui hub.
- **Garda de cale**, aceeași funcție pe care o folosea măturătorul.
  `snapshot_path` ajunge în baza de date ca șir prin HTTP, deci fără ea ruta e
  un **cititor de fișiere arbitrare** pornit din corpul unei cereri — imaginea
  în oglindă a riscului de ștergere reparat la D5. Ambele stau acum în același
  modul: scrise separat, una ar fi reparată și cealaltă uitată.
- **Listă albă de formate.** Containerea nu e suficientă: baza de date sau un
  log căzute în directorul de capturi ar fi altfel citibile printr-o rută de
  imagine.
- **`Cache-Control: no-store`.** O față rămasă în cache-ul de disc al
  browserului supraviețuiește termenului promis, iar pe un laptop partajat ar
  fi vizibilă următorului cont. Retenția ar fi respectată pe hub și falsă pe
  dispozitivul care a afișat imaginea.

`Content-Disposition` poartă id-ul evenimentului, nu numele fișierului:
Starlette ar pune altfel numele real, redivulgând o parte din calea reținută
deliberat. O cale din afara directorului răspunde **500, nu 404** — un 404 s-ar
citi ca „nu e nicio poză aici" și ar ascunde singurul simptom al unei valori de
traversare stocate.

Pe frontend, imaginea nu se poate da direct lui `<Image>`: componenta nu
trimite headere de autentificare, deci rezultatul ar fi un 401 și o casetă
goală fără eroare nicăieri. Se ia cu `fetch` plus header și se convertește în
data URI prin `FileReader.readAsDataURL`. **Nu** `URL.createObjectURL`: React
Native nu implementează blob URL-uri, deci varianta aceea merge pe web și
produce o imagine ruptă pe telefon — adică eșuează abia după instalarea
APK-ului.

### 2. Decizie inversată: `snapshot_expires_at` se publică

Un test existent afirma explicit că termenul **nu** se expune, pe motivul că
clientul nu are nicio decizie de luat cu el. D5 a desființat motivul: fotografia
unei persoane identificate e păstrată, iar perioada de retenție e singurul
lucru care face asta proporțional. Perioada de stocare face parte din informarea
persoanei vizate, deci o aplicație care nu o poate afișa nu poate transmite
informarea.

Nu se derivă în client din `status`, fiindcă valoarea stocată e promisiunea
făcută **la captură** — un client care ar aplica tabelul de politică actual ar
scrie 7 zile pentru o fotografie luată sub o promisiune de 24 de ore.

Perechea `(has_snapshot, snapshot_expires_at)` descrie **trei** stări: fără
fotografie; fotografie pe ceas scurt; fotografie fără expirare automată. A treia
citită ca „fără fotografie" ar ascunde exact imaginile care sunt singura dovadă
a cine a fost acolo. Testul vechi a fost rescris ca să fixeze noua garanție, cu
motivul inversării scris în el.

### 3. Ecranul mințea despre politica foto

`describePhotoPolicy` din `app/event/[id].tsx` descria încă **D2**: scria
utilizatorului că fotografia unei persoane identificate e „aruncată chiar și
când bucla o furnizează". Backendul încetase să facă promisiunea asta la D5.
Ecranul afirma o garanție de confidențialitate pe care sistemul nu o mai oferea
— cel mai rău fel de text de interfață greșit, fiindcă e exact genul de frază pe
care o citește cineva care vrea să știe ce se păstrează despre el.

Acum explicația se derivă din perechea de câmpuri, nu din `status`, deci nu
poate devia de la ce aplică backendul. `formatRetentionDeadline` raportează
separat cazul **depășit**: nimic nu rulează măturătorul periodic (C7), deci un
termen trecut cu fotografia prezentă înseamnă că nu a rulat nimic. Randat ca
„ștearsă", ar afirma o ștergere care nu a avut loc.

### 4. Adresa hub-ului, alesă la rulare

`EXPO_PUBLIC_API_URL` e inlinat de Expo **la build**. Pe laptop invizibil; într-un
APK instalat înseamnă că adresa Pi-ului e încastrată în binar, iar un lease
diferit de la router se repară doar prin rebuild și reinstalare. Pentru
demonstrație, un punct unic de eșec pe un detaliu care nu depinde de nimeni.

Valoarea stocată pe dispozitiv învinge acum implicitul de build. Cardul e
editabil **înainte de autentificare**, pe ecranul de login: o adresă greșită
face login-ul imposibil, deci un ecran de setări accesibil doar după
autentificare ar fi inaccesibil exact când e nevoie.

Trei detalii care sunt corectitudine:

- **Adresa se încarcă înaintea token-ului** în efectul de pornire. Următorul
  lucru pe care îl face efectul e `/api/auth/me`; citită după, prima cerere a
  fiecărei porniri la rece ar pleca spre gazda greșită și sesiunea ar părea
  expirată.
- **Schimbarea adresei golește cache-ul și închide sesiunea.** Datele din
  memorie aparțin hub-ului cu care se vorbea — pe un sistem multi-tenant,
  jurnalul unui hub afișat sub adresa altuia e cea mai gravă confuzie posibilă.
  Iar token-ul a fost semnat de serverul precedent: trimis altuia, divulgă o
  credențială valabilă unei gazde care nu a emis-o.
- **Valoarea normalizată se arată înapoi.** Portul 8000 și schema `http://` se
  adaugă, slash-ul final se taie, iar rezultatul e afișat. Stocat în silență,
  altceva decât ce s-a tastat e fix mecanismul prin care cineva depanează o
  valoare pe care nu o poate vedea.

### 5. Build-ul APK: trei lucruri, dintre care unul blocant complet

`app.json` nu avea `android.package` și nici `ios.bundleIdentifier`, deci
build-ul Android nu pornea deloc. Ales `com.edgeai.surveillance`.

`expo-image-picker` era **instalat dar neînregistrat în `plugins`**. Pe web și
în Expo Go merge, fiindcă permisiunile vin de la gazdă; într-un APK construit
manifestul nu declară accesul la galerie și selectorul cade silențios.

Cel mai important, și negăsit în inventarul inițial: **Android 9+ blochează
HTTP necriptat în build-urile de release.** Fără `usesCleartextTraffic`, APK-ul
nu poate ajunge deloc la `http://192.168.x.x:8000`, adică exact scenariul
demonstrației. Instalat `expo-build-properties` pentru asta, plus
`NSAllowsLocalNetworking` pe iOS, care are aceeași restricție prin App Transport
Security. Ambele sunt **C4 făcută explicită**, nu rezolvată — de scris în
lucrare ca limitare asumată.

Adăugat și `allowBackup: false`: aplicația ține un JWT în Keystore, iar backup-ul
automat în Google Drive al datelor aplicației e o cale de scurgere pentru o
aplicație de supraveghere.

Build fără cont EAS: `npx expo prebuild --platform android`, apoi
`gradlew.bat assembleRelease`.

### Ce NU s-a făcut, și de ce

**Înrolarea feței din poză.** `UserCreate.embedding` primește vectorul direct
de la client, în timp ce specificația cere ca aplicația să trimită imaginea și
backendul să calculeze vectorul. Corectarea cere modelul (A5, încă neales), iar
câmpul e deocamdată singura cale prin care testele de detecție pot înrola fețe,
deci nu se poate scoate izolat. Înregistrat ca **C12**.

Rectificare a unei afirmații din sesiunea asta: am descris câmpul drept o
scurgere prin care „se poate injecta un vector copiat de la altcineva". Formularea
era exagerată. Doar un ADMIN poate scrie, iar un ADMIN poate oricum înrola pe
cine vrea — deci nu e escaladare de privilegii, e abatere de arhitectură, cu
consecința practică reală că aplicația nu poate încă înrola o față dintr-o poză.

**Teste de frontend.** Zero, față de 144 pe backend. `tsc` și `expo export`
prind erori de tip și de graf de import, nu regresii de comportament: nimic nu
ar prinde dacă garda de rol dispare iar din ecranul de persoane, defectul deja
reparat o dată. Cere `jest-expo` plus `@testing-library/react-native`, adică o
decizie de dependențe, nu o reparație.

---

## Sesiune 30 noiembrie 2026 (continuare) — decizia D6: cine vede ce

Cerut de utilizatoare: un `APP_USER` trebuie să vadă poze cu **orice** persoană
trece pe lângă o cameră, monitorizată sau nu. **146 de teste trec** (de la 144),
`tsc` curat.

### Problema nu era la poze, era la jurnal

Regula din Faza 1 era: ADMIN vede tot hub-ul, `APP_USER` vede doar evenimentele
care îl **numesc pe el**. Ruta de imagine refolosea verificarea evenimentului,
deci poza urma automat regula jurnalului.

Consecința pe care nimeni nu a intenționat-o: un eveniment `INTRUDER` **nu
numește nimeni** — `user_id` e NULL, fiindcă un intrus e prin definiție
neidentificat. Deci nu se potrivea cu niciun `APP_USER` și era invizibil pentru
orice cont care nu era administrator.

Adică aplicația nu putea răspunde la întrebarea pentru care există — „a fost
cineva aici?" — exact în cazul care contează. Fotografia străinului, singurul
lucru cu adevărat util pe care sistemul îl produce, era singura fotografie pe
care aplicația nu o putea arăta.

Nu era o reparație de poze. Era o regulă greșită.

### Ce s-a schimbat

Orice cont care se poate autentifica citește tot jurnalul hub-ului său, cu
fotografii. Rolurile diferă prin ce pot **schimba**, nu prin ce pot citi.

Regula se decide într-un singur loc, `journal_scope` în `log_router.py`,
folosită de toate cele trei rute de citire. Întoarce `None` pentru orice rol,
deci pare redundantă — dar **mecanismul** de restricție rămâne în `LogService`,
nefolosit de HTTP și intact. O îngustare ulterioară e o modificare într-o
funcție, nu în trei rute și o semnătură de serviciu.

### Lucrul care a validat o decizie de proiectare anterioară

Ruta de imagine **nu a fost editată deloc.** Politica fotografiilor s-a lărgit
automat, fiindcă nu are regulă proprie — refolosește verificarea evenimentului.

Asta e exact argumentul pentru care am refuzat, cu câteva ore înainte, să scriu
o a doua regulă pentru imagini. O regulă separată, mai strictă, ar fi
supraviețuit schimbării și ar fi continuat să ascundă în silență exact pozele pe
care jurnalul le arăta deja. Două reguli deviază, și cea care deviază în liniște
e mereu cea strictă.

### Alternativa respinsă

Varianta de mijloc: `APP_USER` vede alertele plus evenimentele proprii, dar nu
trecerile normale ale celorlalți oameni cunoscuți. Ar fi răspuns la „a fost
cineva străin la mine acasă?" fără să devină un registru al mișcărilor
familiei, și ar fi fost mai ușor de apărat la capitolul de protecția datelor.

Respinsă pentru că premisa sistemului e o **gospodărie**, nu o organizație:
oamenii din casă se văd oricum între ei, iar un model de confidențialitate care
îi separă ar fi strictețe pe hârtie și nu în fapt.

### Costul, de apărat în lucrare

Fiecare cont care se poate autentifica vede fața stocată a fiecărei persoane
înrolate, de fiecare dată când trece pe lângă o cameră. Sunt date biometrice
despre **terți**, nu doar despre străini. Promovarea cuiva la `APP_USER` devine
o decizie despre acces la datele celorlalți locatari, nu despre comoditate.

Ce limitează expunerea e **retenția**, nu accesul: fotografia unei persoane
identificate are termen scurt (D5), deci jurnalul nu devine o arhivă permanentă
a mișcărilor gospodăriei. D6 lărgește cine vede, D5 limitează cât timp există
ceva de văzut — fără D5, D6 ar fi inacceptabilă. Înregistrat ca C13.

### Ce NU s-a lărgit, și e fixat de teste

**Izolarea între hub-uri.** `hub_id` vine din token la fiecare apel, iar scopul
pe persoană era un parametru separat — două restricții independente. Un
eveniment sau o fotografie a altui hub răspunde în continuare 404, pentru
ambele roluri. Testat explicit pe rolul căruia i s-a lărgit scopul, fiindcă
pericolul la eliminarea unei restricții e să elimini mai mult decât ai vrut.

**Autentificarea.** O cerere fără token primește 401, cu test chiar lângă
lărgirea regulii: „oricine se poate autentifica" e la o editare neglijentă de
„oricine".

### Patru teste inversate, nu șterse

Fiecare are scris în docstring motivul inversării, ca să nu arate ca o
slăbire de garanție făcută din comoditate:

| Test | Era | E |
|---|---|---|
| `test_app_user_reads_someone_elses_event` | 404 | 200 |
| `test_an_app_user_reads_an_intruder_photo` | 404 | 200 |
| `test_an_app_user_reads_another_enrolled_persons_photo` | 404 | 200 |
| `test_app_user_sees_the_whole_hub_but_changes_nothing` | `total == 1` | `total == 2`, plus refuz 403 la ștergere în masă |

Ultimul a primit și jumătatea de scriere. Citirea singură nu mai spune nimic
despre rol, deci testul afirmă acum ambele: `APP_USER` citește tot **și** e
refuzat la ștergerea în masă — cea mai distructivă operație din sistem.

Al treilea e testul pe care capitolul de protecția datelor trebuie să îl apere.
Dacă politica se îngustează vreodată, acela trebuie să cadă primul.
