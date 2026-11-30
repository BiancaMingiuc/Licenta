# Decizii de arhitectură

Fiecare decizie e notată cu motivul **și cu alternativa respinsă**. A doua
parte e cea care contează în lucrare: o decizie fără alternativă respinsă nu e
o decizie, e o întâmplare.

---

## D1 — Acces remote prin VPN, nu prin expunerea API-ului

**Decizia.** Accesul din afara casei se face prin VPN (WireGuard sau Tailscale).
Pi-ul nu se expune niciodată direct pe internet și nu se deschide niciun port în
router.

**Motivul.** Pi-ul intră în aceeași rețea privată cu telefonul, iar pentru
aplicație nu se schimbă nimic: hub-ul are pur și simplu un IP privat stabil.
Tailscale vede metadate de coordonare, nu traficul; WireGuard pe server propriu
nu vede nimic. Afirmația „zero cloud" rămâne validă.

**Alternativa respinsă.** Port forwarding. Un Pi care rulează supravegherea
unei case, accesibil public, e scanat în câteva ore.

**Regulă operațională.** Niciun acces remote pe Pi înainte să existe
autentificare. Condiția e îndeplinită din momentul în care JWT + bcrypt au
intrat în backend.

**Consecință acceptată.** Cu VPN **nu există notificare push**. Alerta se vede
la deschiderea aplicației, cu VPN-ul pornit. Push real cere Firebase Cloud
Messaging sau APNs, adică exact serviciul cloud pe care arhitectura îl exclude.
Vezi [limitarea C9](10-puncte-deschise.md).

---

## D2 — Fotografia se păstrează doar pentru persoana neidentificată

**Decizia.** Fotografia capturată de buclă se păstrează pentru `INTRUDER` și
`EMPTY_WHITELIST`. Se aruncă pentru persoanele identificate și pentru defecte.

**Motivul.** Dacă persoana e identificată, identitatea e deja în jurnal, iar
fotografia nu adaugă nimic la înregistrare. Dacă **nu** e identificată, imaginea
e singura dovadă că a fost cineva acolo, deci fără ea evenimentul e inutil.
Pentru defecte nu e implicată nicio persoană, deci nu e nimic de fotografiat.

**Alternativa respinsă la momentul deciziei.** Păstrarea tuturor fotografiilor.
Ar fi însemnat o arhivă permanentă a fețelor gospodăriei.

**Status: amendată de D5.** Partea despre defecte rămâne neschimbată și nu are
voie să derive.

---

## D3 — Sistem de supraveghere și alertare, fără actuator de încuietoare

**Decizia.** Sistemul observă și alertează. Nu controlează o încuietoare.

**Motivul.** A schimbat vocabularul întregului contract. Înainte de D3 sistemul
acorda acces fizic, deci contractul vorbea în termeni de
`GRANTED`/`DENIED`. După D3 un rezultat nu mai e o permisiune, ci o
**clasificare** a ceea ce a fost detectat.

**Consecința care contează pentru model de atac.** Fără încuietoare, atacul
real nu e intrarea, ci **suprimarea alertei**. O fotografie a unei persoane
înrolate, ținută în fața camerei, face hub-ul să scrie `KNOWN` în loc de
`INTRUDER`. Vezi [limitarea C1](10-puncte-deschise.md) și decizia D5.

**Consecință asupra permisiunilor.** `allowed_cameras` nu mai e o listă de
permisiuni de acces, ci o descriere a normalității: zonele în care o persoană e
**așteptată**. O deviere produce `UNEXPECTED_ZONE`, semnal valid de
supraveghere, nu eroare.

---

## D4 — TanStack Query ca strat de stare de server (23 noiembrie 2026)

**Decizia.** `@tanstack/react-query` înlocuiește canalele de invalidare scrise
de mână.

**Motivul.** Existau două canale cu **forme diferite** pentru aceeași problemă:
`journalSignals.ts` pasa id-urile șterse (jurnalul e paginat), iar
`peopleSignals.ts` ținea un contor monoton de versiune (`/api/whitelist/` nu e
paginat). Două soluții divergente pentru o problemă unică însemnau că a treia
entitate ar fi adus o a treia formă.

**Ce s-a câștigat concret.** Trei proprietăți de corectitudine au trecut din
codul ecranelor în configurație: un răspuns nu mai poate ateriza pe filtrul
greșit (contorul de secvență a fost eliminat, clasa de defect cu el), cererile
cu răspuns nu se mai reîncearcă niciodată, iar cache-ul se golește la
deconectare.

**Alternativa respinsă.** Un al treilea canal scris de mână.

---

## D5 — Fotografia persoanei cunoscute se păstrează, cu termen (24 noiembrie 2026)

**Decizia.** Fotografia unei persoane **identificate** se păstrează, dar pe un
ceas scurt, după care se șterge automat. Fotografia unei persoane
neidentificate rămâne fără expirare automată, până la o ștergere manuală.
Defectele nu stochează nimic, ca înainte.

| Motiv | Fotografie | Termen |
|---|---|---|
| `KNOWN` | păstrată | scurt, configurabil |
| `UNEXPECTED_ZONE` | păstrată | scurt, același |
| `INTRUDER` | păstrată | fără expirare automată |
| `EMPTY_WHITELIST` | păstrată | fără expirare automată |
| `CAMERA_UNKNOWN`, `CAMERA_DISABLED`, `DEGRADED` | niciodată | — |

**Motivul.** Sistemul nu are verificare de viu (limitarea C1). O fotografie a
unei persoane înrolate, ținută în fața camerei, produce un rând `KNOWN`. Fără
imagine, rândul acela e **indistinct** de persoana reală care trece. Asta ar
face ca singurul atac pe care designul îl recunoaște să fie și singurul pe care
nu îl poate proba.

**Ce face decizia acceptabilă.** Perioada de retenție este tot ce o face
acceptabilă. O arhivă permanentă a fețelor gospodăriei ar fi o răspundere mult
mai mare decât atacul împotriva căruia apără. De aceea promisiunea are valoare
doar dacă ceva o aplică efectiv — vezi mecanismul mai jos.

**Perioada: încă nedecisă.** 24 de ore sau 7 zile, înregistrat ca
[punct deschis A4](10-puncte-deschise.md). Este o **variabilă de mediu**,
`SNAPSHOT_RETENTION_HOURS_IDENTIFIED`, nu o constantă în cod, deci schimbarea e
o setare de instalare și lucrarea poate raporta măsurători pentru ambele
variante. Implicit **24**, fiindcă atât timp cât decizia e deschisă direcția
conservatoare e cea care stochează mai puține date biometrice.

### Mecanismul

**Termenul se scrie pe rând, la captură.** Coloana `snapshot_expires_at`
(migrarea 5). Nu se recalculează din `timestamp` și politica curentă, și motivul
e de protecția datelor, nu de performanță: perioada de stocare face parte din
ce i se comunică persoanei vizate la colectare, deci o fotografie capturată sub
o promisiune de 24 de ore trebuie ștearsă după 24 de ore **chiar dacă politica
se relaxează ulterior la 7 zile**. Recalcularea la măturare ar extinde în
silență o promisiune deja făcută.

**Măturătorul**, `app/services/snapshot_service.py`, e transport-agnostic ca
`DetectionService`: nu aruncă `HTTPException`, fiindcă apelantul care contează e
bucla de pe Pi.

Trei detalii de implementare care sunt corectitudine:

1. **Fișierul se șterge înainte de a goli coloana.** În ordinea inversă, o
   cădere între cele două operații ar orfelina fișierul permanent: nimic nu ar
   mai ține minte că există, deci nimic nu l-ar mai șterge vreodată.
2. **O cale din afara directorului de capturi e refuzată și numărată.**
   `snapshot_path` **nu e o valoare internă**: ajunge ca șir pe
   `DetectionRequest`, prin HTTP, și e stocat textual. Fără gardă, lanțul
   transformă un șir trimis într-o cerere într-o ștergere de fișier arbitrar
   (`../../../app/main.py`). Refuzul se numără în loc să fie ignorat, fiindcă un
   măturător care sare în silență peste rânduri ar ascunde exact faptul că
   fotografiile se acumulează peste termen.
3. **Evenimentul supraviețuiește ștergerii fotografiei.** „O persoană cunoscută
   a trecut la 14:02" e înregistrarea de audit și are retenția ei proprie.
   Ștergerea rândului ar transforma o regulă de retenție a fotografiilor în
   pierdere de jurnal.

**Ce lipsește încă.** Nimic nu apelează măturătorul periodic. Programarea lui
aparține Fazei 3, când încep să existe fotografii reale. Vezi
[C7](10-puncte-deschise.md).


---

## D6 — Citirea jurnalului e la nivel de hub, nu de persoană (30 noiembrie 2026)

**Decizia.** Orice cont care se poate autentifica citește **tot** jurnalul
hub-ului său, inclusiv fotografiile — ale intrușilor și ale persoanelor
înrolate. Rolurile diferă prin ce pot **schimba**, nu prin ce pot citi.

| Rol | Citește | Modifică |
|---|---|---|
| `ADMIN` | tot jurnalul hub-ului, cu poze | înrolează persoane, administrează camere, șterge evenimente |
| `APP_USER` | tot jurnalul hub-ului, cu poze | nimic |
| `MONITORED` | nu se poate autentifica | — |

**Motivul.** Regula anterioară — `APP_USER` vede doar evenimentele care îl
numesc pe el — avea o consecință pe care nimeni nu a intenționat-o: un
eveniment `INTRUDER` **nu numește nimeni** (`user_id` e NULL, fiindcă un intrus
e prin definiție neidentificat). Deci nu se potrivea cu niciun `APP_USER` și era
invizibil pentru orice cont care nu era administrator.

Adică aplicația nu putea răspunde la întrebarea pentru care există — „a fost
cineva aici?" — exact în cazul care contează. Fotografia străinului, singurul
lucru cu adevărat util pe care sistemul îl produce, era singura fotografie pe
care aplicația nu o putea arăta.

**Alternativa respinsă.** Varianta de mijloc: `APP_USER` vede alertele plus
evenimentele proprii, dar nu trecerile normale ale celorlalți oameni cunoscuți.
Ar fi răspuns la „a fost cineva străin la mine acasă?" fără să devină un
registru al mișcărilor familiei, și ar fi fost mai ușor de apărat la capitolul
de protecția datelor.

Respinsă pentru că utilizatoarea a cerut explicit ca aplicația să arate și
fotografiile persoanelor monitorizate. Premisa sistemului e o gospodărie, nu o
organizație: oamenii din casă se văd oricum între ei, iar un model de
confidențialitate care îi separă ar fi strictețe pe hârtie, nu în fapt.

**Costul acceptat, de scris în lucrare.** Fiecare cont care se poate autentifica
vede fața stocată a fiecărei persoane înrolate, de fiecare dată când trece pe
lângă o cameră. Sunt **date biometrice despre terți**, nu doar despre străini.
Ce limitează expunerea rămâne retenția: fotografia unei persoane identificate
are termen scurt (D5), deci jurnalul nu devine o arhivă permanentă a mișcărilor
gospodăriei. Înregistrat ca [limitarea C13](10-puncte-deschise.md).

**Ce NU s-a lărgit.** Izolarea între hub-uri. `hub_id` vine din token la fiecare
apel, iar scopul pe persoană era un parametru separat — două restricții
independente. Un eveniment al altui hub răspunde în continuare **404, nu 403**,
pentru ambele roluri, iar asta e fixat explicit de teste tocmai pentru că
pericolul la eliminarea unei restricții e să elimini mai mult decât ai vrut.

### Mecanismul

Regula se decide într-un singur loc, funcția `journal_scope` din
`app/routers/log_router.py`, folosită de toate cele trei rute de citire
(listare, un eveniment, imaginea).

Întoarce `None` pentru orice rol, deci pare redundantă. Nu e: **mecanismul** de
restricție rămâne în `LogService` (parametrul `restrict_to_user_id`), nefolosit
de HTTP dar intact. Dacă regula se îngustează din nou — de exemplu la varianta
de mijloc respinsă mai sus — e o modificare într-o funcție, nu în trei rute și
o semnătură de serviciu.

Al doilea motiv pentru care e o singură funcție: **ruta de imagine nu are
regulă proprie.** Refolosește verificarea evenimentului, deci când regula
jurnalului s-a lărgit, politica fotografiilor a urmat **fără să fie editată**. O
a doua regulă, mai strictă, scrisă separat pentru imagini, ar fi supraviețuit
schimbării și ar fi continuat să ascundă în silență exact pozele pe care
jurnalul le arăta deja.


---

## D7 — Înrolarea se face din camera hub-ului, comandată din aplicație (30 noiembrie 2026)

**Decizia.** Fața nouă se înregistrează **din camera hub-ului**, cu persoana
stând în fața ei. Aplicația trimite doar o comandă — „captează următoarea față
bună de pe camera X și atribuie-o persoanei Y" — iar tot restul se întâmplă pe
Pi. Nicio imagine nu circulă prin rețea, în nicio direcție.

| Pasul | Unde se întâmplă |
|---|---|
| ADMIN apasă „Înrolează din cameră" | aplicație |
| comanda ajunge pe hub | rețea locală: **un nume și un id de cameră** |
| persoana stă în fața camerei | în fața camerei |
| se alege cel mai bun cadru din câteva secunde | **pe Pi** |
| se calculează vectorul | **pe Pi** |
| imaginea se aruncă | **pe Pi** |
| se răspunde „gata" | rețea locală: un rezultat, nu date |

**Motivul.** Referința trebuie să vină din **aceeași cameră care face
recunoașterea.**

Modelul nu vede „o față", vede pixeli. Aceeași față fotografiată cu un telefon
— lumină bună, mulți megapixeli, de aproape, unghi avantajos — produce alt
vector decât atunci când e văzută de un C270 la 640×480, de la un metru, sub
becul din hol. Ambele măsurători sunt corecte; sunt măsurători **în condiții
diferite**, iar vectorii se depărtează unul de altul.

Consecința e zilnică, nu teoretică: hub-ul ar compara vectori-de-cameră cu
vectori-de-telefon, asemănarea ar ieși sistematic mai mică, iar singura
reparație la îndemână ar fi **coborârea pragului** — exact modificarea care
începe să accepte străini. O decizie de comoditate la înrolare s-ar plăti ca
pierdere de securitate la fiecare trecere.

Al doilea motiv: o poză din galerie poate fi **poza unei poze**. Se poate
înrola astfel o persoană care nu a fost niciodată acolo. La înrolarea din
cameră, administratorul vede omul real în fața lui — supravegherea umană e
parte din mecanism, nu un adaos.

**Alternativa respinsă.** Calea din specificația inițială: aplicația trimite
imaginea, backendul calculează vectorul și aruncă poza. Permite înrolarea
cuiva care nu e acasă, ceea ce e un avantaj real.

Respinsă pentru argumentul de calitate de mai sus, și cu un câștig secundar:
nu mai e nevoie de nicio rută care primește imagini, deci nu există nici
suprafața de atac care vine cu încărcarea de fișiere. Abaterea de la
specificație e **conștientă și cu motiv măsurabil** — pragul pe care l-ar cere
înrolarea din telefon se poate măsura și raportat în lucrare.

**Rămâne nedecis** dacă se păstrează calea cu poză ca variantă secundară, cu
calitate declarat mai slabă, pentru cineva care nu poate veni în fața camerei.
Nu blochează nimic: calea din cameră se construiește oricum prima.

### Consecințe

**Se închide C12** fără să fie nevoie de o rută multipart. Câmpul `embedding`
din `UserCreate` și `UserUpdate` iese din contractul public: vectorul nu mai e
niciodată primit de la client, ci produs într-un singur loc, pe hub.

**Vectorii se calculează într-un singur loc.** Dacă spike-ul ar calcula ai lui
și backendul ai lui, într-o zi cele două ar diferi — alt model, altă versiune,
altă ordine a pașilor — iar sistemul ar începe să refuze oameni fără niciun
mesaj de eroare, pentru că fiecare parte are dreptate separat.

**Demonstrația devine robustă**, și e un efect lateral care contează mai mult
decât pare. Înrolarea din cameră durează treizeci de secunde, deci se poate
reface **în sala în care are loc susținerea, sub lumina de acolo**. O referință
capturată acasă și folosită într-o sală cu neon e exact nepotrivirea de condiții
descrisă mai sus, iar la susținere s-ar citi ca sistem care nu funcționează.
Vezi [A9](10-puncte-deschise.md).
