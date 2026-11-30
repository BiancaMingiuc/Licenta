# Securitate și protecția datelor

Acest document e sursa directă a capitolului GDPR din lucrare.

## Autentificare și autorizare

- **Parole**: bcrypt. Niciodată în clar, niciodată în log.
- **Sesiune**: JWT. Secretul se citește din variabila de mediu
  `ACCESS_CONTROL_JWT_SECRET`.
- **`hub_id` și rolul** vin din token, niciodată din cererea clientului.
- **`user_name`** e derivat la scriere din persoana referită, niciodată primit
  de la client.
- **`timestamp`** e generat de server, ca un client să nu poată antedata un
  eveniment într-un jurnal de audit.

Gărzile se aplică în două locuri independent: la nivel de rută și în ecran.
Vezi [04-frontend.md](04-frontend.md) pentru defectul real pe care asta a
descoperit.

### 404 în loc de 403

Resursa altui hub produce **404**. Un 403 ar confirma că resursa există, ceea ce
e deja o scurgere — și, între hub-uri, o scurgere despre sistemul altcuiva.

Nu mai există un al doilea caz de 404 pe acest motiv: după
[D6](05-decizii.md), evenimentul altei persoane din propriul hub e **citibil**,
nu ascuns.

## Minimizarea datelor

Proprietatea centrală: **nu poți scurge ce nu ai stocat.** Minimizarea nu e o
promisiune în text, e o proprietate a arhitecturii.

### Înrolarea nu păstrează fotografia

Aplicația trimite imaginea la backend. Backendul extrage fața normalizată
112×112×3, calculează vectorul, **aruncă poza** și stochează doar vectorul în
coloana `embedding`.

Deci în tot sistemul nu există nicio fotografie de înrolare, niciunde. Un
vector nu e reversibil într-o față.

Embedding-urile **nu se calculează niciodată pe telefon**. Calculul e
centralizat în backend, ceea ce înseamnă un singur model, o singură versiune și
un singur loc în care se aplică politica.

### Fotografiile de supraveghere

Politica e [decizia D5](05-decizii.md). Rezumat:

| Motiv | Fotografie | Termen |
|---|---|---|
| `KNOWN`, `UNEXPECTED_ZONE` | păstrată | scurt, configurabil (implicit 24 h) |
| `INTRUDER`, `EMPTY_WHITELIST` | păstrată | până la ștergere manuală |
| cele trei defecte | niciodată | — |

Justificarea pentru păstrarea fotografiei unei persoane cunoscute e specifică și
limitată: sistemul nu are verificare de viu, deci fotografia e singura cale de a
distinge persoana reală de o poză a ei ținută în fața camerei. Perioada scurtă e
tot ce face asta proporțional.

**Termenul se scrie pe rând la captură**, nu se recalculează mai târziu, exact
pentru că perioada de stocare face parte din informarea persoanei vizate. O
relaxare ulterioară a politicii nu are voie să prelungească o promisiune deja
făcută.

### Ce nu pleacă niciodată către client

`snapshot_path` nu apare în niciun răspuns al API-ului. `LogEntity.from_row` e
singura conversie spre client și îl elimină, derivând `has_snapshot: bool`.

Calea pe disc e detaliu operațional despre hub, iar reținerea ei e exact ce face
din ruta dedicată de imagine singura cale prin care o față iese din sistem.

Testele afirmă că **câmpul e absent**, nu că valoarea e nulă. Distincția e
întreaga garanție: azi coloana e mereu `NULL`, deci o rută care întoarce rândul
brut arată curată, iar din Faza 3 ar începe să divulge o cale pe discul
hub-ului.

### Termenul, în schimb, se publică

`snapshot_expires_at` **se expune** (30 noiembrie 2026). Decizia s-a inversat,
și motivul e chiar GDPR-ul: D5 păstrează fotografia unei persoane identificate,
iar perioada de retenție e singurul lucru care face asta proporțional. Perioada
de stocare face parte din informarea persoanei vizate, deci o aplicație care nu
o poate afișa nu poate transmite informarea.

Nu se derivă în client din `status`: valoarea stocată e promisiunea făcută la
captură, iar un client care ar aplica tabelul de politică actual ar afirma 7
zile pentru o fotografie luată sub o promisiune de 24 de ore — exact eroarea
pe care termenul pe rând o previne.

Câmpul nu numește niciun fișier și nu descrie nicio locație.

### Ruta de imagine

`GET /api/logs/{doc_id}/snapshot`, singura cale pe care o față părăsește hub-ul.

**Nu are regulă proprie de acces.** Refolosește verificarea evenimentului, deci
orice cont autentificat citește orice fotografie a hub-ului său — inclusiv
fețele persoanelor înrolate ([decizia D6](05-decizii.md)).

Absența unei a doua reguli e ceea ce a făcut D6 să funcționeze corect: când
regula jurnalului s-a lărgit, politica fotografiilor a urmat **fără să fie
editată**. O regulă separată, mai strictă, scrisă pentru imagini, ar fi
supraviețuit schimbării și ar fi continuat să ascundă în silență pozele pe care
jurnalul le arăta deja. Două reguli deviază, și cea care deviază în liniște e
mereu cea strictă.

### Costul acceptat prin D6

Asta e partea pe care capitolul de protecția datelor trebuie să o apere, nu să
o ocolească.

Fiecare cont care se poate autentifica vede fața stocată a fiecărei persoane
înrolate, de fiecare dată când trece pe lângă o cameră. Sunt **date biometrice
despre terți**, nu doar despre străini.

Alternativa respinsă era varianta de mijloc: `APP_USER` vede alertele plus
evenimentele proprii, dar nu trecerile normale ale celorlalți oameni cunoscuți.
Ar fi fost mai ușor de apărat. A fost respinsă pentru că premisa sistemului e o
**gospodărie**, nu o organizație: oamenii din casă se văd oricum între ei, iar
un model de confidențialitate care îi separă ar fi strictețe pe hârtie și nu în
fapt.

Ce limitează expunerea e **retenția**, nu accesul. Fotografia unei persoane
identificate are termen scurt (D5), deci jurnalul nu devine o arhivă permanentă
a mișcărilor gospodăriei. Cele două decizii se sprijină una pe alta: D6 lărgește
cine vede, D5 limitează cât timp există ceva de văzut. Fără D5, D6 ar fi
inacceptabilă.

Consecința practică de scris în lucrare: promovarea cuiva la `APP_USER` nu mai
e o decizie despre comoditate, e o decizie despre acces la date biometrice ale
celorlalți locatari. Cine administrează hub-ul trebuie să știe asta — în
aplicație, ecranul de persoane listează explicit, la fiecare rol, ce poate
citi. Înregistrat ca [limitarea C13](10-puncte-deschise.md).

### Ce NU s-a lărgit

Izolarea între hub-uri. `hub_id` vine din token la fiecare apel, iar scopul pe
persoană era un parametru separat — două restricții independente. Un eveniment
sau o fotografie a altui hub răspunde în continuare 404, pentru **ambele**
roluri, și asta e fixat de teste explicit: pericolul la eliminarea unei
restricții e să elimini mai mult decât ai vrut.

Și autentificarea. D6 a lărgit ce citește un cont **autentificat**, nimic mai
mult: o cerere fără token primește 401. Fixat de un test chiar lângă lărgirea
regulii, fiindcă „oricine se poate autentifica" e la o editare neglijentă de
„oricine".

Patru gărzi pe rută:

1. **Accesul se verifică înaintea atingerii discului.** În ordinea inversă,
   timpul de răspuns ar diferi între „nu există" și „e al altui hub" — un
   oracol de existență pentru id-urile altui hub.
2. **Garda de cale**, aceeași funcție pe care o folosește măturătorul. Fără ea,
   ruta e un **cititor de fișiere arbitrare** pornit din corpul unei cereri.
   Imaginea în oglindă a riscului de ștergere, de aceea ambele stau în același
   modul: scrise în două locuri, una ar fi reparată și cealaltă uitată.
3. **Listă albă de formate** (`.jpg`, `.jpeg`, `.png`). Containerea nu e
   suficientă — baza de date sau un log căzute în directorul de capturi ar fi
   altfel citibile printr-o rută de imagine.
4. **`Cache-Control: no-store`.** O față rămasă în cache-ul de disc al
   browserului supraviețuiește termenului pe care hub-ul l-a promis, iar pe un
   laptop partajat ar fi vizibilă următorului cont autentificat. Retenția ar fi
   respectată pe hub și falsă pe dispozitivul care a afișat imaginea.

`Content-Disposition` poartă id-ul evenimentului, nu numele fișierului de pe
disc: Starlette ar pune altfel numele real, redivulgând o parte din calea pe
care API-ul o reține deliberat.

O cale din afara directorului răspunde **500, nu 404**. Un 404 s-ar citi ca „nu
e nicio poză aici" și ar ascunde singurul simptom al unei valori de traversare
stocate — același motiv pentru care măturătorul numără refuzurile în loc să le
sară în liniște.

### Fișierele nu se șterg odată cu rândurile

Ștergerea în masă din jurnal șterge rânduri, **nu fișiere JPEG**. De aceea
`PurgeResult` raportează `with_snapshot`: un administrator care aplică o
politică de retenție trebuie să nu creadă greșit că au plecat și fotografiile.
Ecranul de retenție afișează cifra asta explicit.

Măturătorul de retenție e cel care șterge fișiere, și doar pe cele expirate.

## Garda de cale

`snapshot_path` ajunge ca șir pe `DetectionRequest`, prin HTTP, și e stocat
textual. Două lucruri diferite acționează apoi pe calea aceea: măturătorul
**șterge** fișierul pe care îl numește, iar ruta de imagine îl **citește**.
Fără gardă, același șir trimis într-o cerere devine o **ștergere de fișier
arbitrar** pe o cale și o **citire de fișier arbitrar** pe cealaltă.

De aceea garda e o singură funcție, `is_inside_snapshot_root`, în același
modul cu ambii apelanți. Scrisă în două locuri, una ar fi reparată și cealaltă
uitată.

Garda: calea e acceptată doar dacă `Path(candidate).resolve()` cade efectiv în
directorul de capturi configurat. `resolve()` e cel care face treaba — colapsează
segmentele `..` și urmărește legăturile simbolice, deci o cale care doar *pare*
conținută e respinsă pe locația ei reală, nu pe scrierea ei.

Pe calea de ștergere, o cale refuzată se **numără și se lasă în pace**. Golirea
coloanei ar șterge singura dovadă că s-a scris vreodată o cale din afara
directorului. Pe calea de citire, aceeași condiție răspunde 500, din același
motiv: condiția trebuie să fie vizibilă, nu îngropată într-un 404.

## Ce nu e rezolvat

| Limitare | Stare |
|---|---|
| Fără verificare de viu (anti-spoofing) | acceptată, documentată, model de atac explicit; cere senzor de adâncime sau IR activ, adică altă lucrare |
| HTTP în loc de HTTPS pe LAN | acceptată pentru demonstrație; un dispozitiv din aceeași rețea ar putea citi token-ul. Acum explicită și în configurația de build (`usesCleartextTraffic`, `NSAllowsLocalNetworking`), fără care un APK de release nu ajunge deloc la hub |
| Măturătorul nu rulează periodic | de făcut în Faza 3. Până atunci un termen depășit cu fotografia prezentă e o stare reală, iar ecranul de eveniment o declară în loc să pretindă o ștergere care nu a avut loc |
| Înrolarea acceptă vectorul de la client | abatere de la specificație, nu escaladare de privilegii — doar un ADMIN poate scrie. Se închide când modelul e ales |
| Fără notificare push | consecință a premisei zero-cloud |
| Token-ul în `localStorage` pe web | un defect XSS l-ar scurge; vezi nota din `src/auth/storage.ts` |

Toate sunt în [10-puncte-deschise.md](10-puncte-deschise.md) cu identificatori
stabili, ca să poată fi citate din lucrare.

## Datele biometrice nu intră niciodată în git

`.gitignore` exclude explicit:

```
.venv-ai/
/spike/models/
/spike/faces/
```

`spike/faces/` conține fotografii faciale de test. Regula e aceeași garanție pe
care o face aplicația când aruncă poza după ce calculează vectorul.

Atenție: regula `.venv/` **nu** acoperă `.venv-ai/` — se potrivește cu un
director numit exact `.venv`. Verificat cu `git check-ignore -v`.
