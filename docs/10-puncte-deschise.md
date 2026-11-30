# Puncte deschise

Trei categorii. Identificatorii sunt **stabili**, ca să poată fi citați din
lucrare și din cod.

- **A** — decizii care așteaptă utilizatoarea
- **B** — măsurători care lipsesc
- **C** — limitări acceptate conștient

---

## A — Decizii în așteptare

| # | Decizie | De ce blochează | Când |
|---|---|---|---|
| ~~A1~~ | **DECIS (24 nov 2026): greutăți preantrenate, fără antrenare proprie.** Se modifică exclusiv inferența | — | închis |
| A2 | **Un șablon per persoană sau mai multe** (3-5 vectori din unghiuri diferite, potrivire pe maxim) | reduce respingerile false la profil; crește ușor FAR; schimbă coloana `embedding` și `matching.py` | Faza 3; dacă se face, se combină cu A3 într-o singură migrare |
| A3 | **`embedding_dim` și `model_version` în schemă** | fără ele, schimbarea modelului face vectorii vechi incomparabili în silență | înainte de primele înrolări reale |
| A4 | **Perioada de retenție pentru fotografia unei persoane identificate: 24 de ore sau 7 zile** | e deja implementată ca variabilă de mediu (`SNAPSHOT_RETENTION_HOURS_IDENTIFIED`, implicit 24), deci nu blochează cod — blochează doar ce se scrie în lucrare și în informarea persoanei vizate | înainte de instalarea pe Pi |
| A5 | **Checkpoint-ul exact ArcFace / IResNet** | baseline-ul de pe Pi trebuie măsurat cu exact modelul reimplementat în C++; schimbarea la jumătate invalidează toate măsurătorile | înainte de Etapa B |
| A6 | **Cât cod se preia din PyDTNN** | GPL v3: cod copiat face codul derivat GPL; inspirația din abordare nu obligă | începutul Fazei 4 |
| ~~A7~~ | **DECIS (30 noiembrie 2026): fără vedere pe timp de noapte.** Nu se cumpără cameră NoIR și nu se montează iluminator IR. Sistemul funcționează în condiții de lumină adecvată, iar limitarea se documentează explicit — vezi [C11](#c--limitări-acceptate) | — | închis |
| A8 | **Amplasarea fizică a camerei** | la 3-4 m o față are 60-100 px, sub cei 112 px pe care modelul îi cere. Se rezolvă prin montare mai aproape de punctul de trecere sau prin lentilă cu unghi mai îngust. Determină și unghiul față de direcția de mers, care decide dacă fața e aproape frontală ([C2](#c--limitări-acceptate)). **Aritmetica pentru C270** (FOV diagonal 55° → ~45° orizontal la 4:3; față ~16 cm → `123/D` px la 640×480): 1 m = 123 px ✓, 2 m = 61 px ✗, 3 m = 41 px ✗. La 1280×720: 1 m = 226 px ✓, 2 m = 113 px la limită, 3 m = 75 px ✗. **Deci max ~1 m la 640×480 și ~2 m la 720p; nicio variantă nu ajunge la 3-4 m.** Banda USB 2.0 explică de ce 720p e doar MJPEG: `1280×720×2×30` = 55 MB/s vs `640×480×2×30` = 18 MB/s. Formatele reale se citesc de pe dispozitiv cu `v4l2-ctl -d /dev/video0 --list-formats-ext`, nu se presupun | înainte de instalarea definitivă |
| A9 | **Cum se face demonstrația în afara casei** (susținere, prezentare la facultate) | rețeaua universității **nu e o presupunere sigură**: multe rețele de campus au izolare între clienți, deci laptopul nu poate ajunge la Pi chiar dacă ambele sunt pe același WiFi, iar `eduroam` cere autentificare per dispozitiv. Variantele: (a) Pi-ul își face propria rețea WiFi, cu adresă fixă — nu depinde de nimic extern și merge și într-o sală fără internet; (b) hotspot de pe telefon, zero echipament în plus, dar adresa o atribuie telefonul; (c) router de călătorie, adrese identice mereu, un obiect în plus de cărat; (d) cablu Ethernet direct laptop-Pi, exclude telefonul și cere port Ethernet. **Recomandat (a), cu (b) ca rezervă.** Decide și ce se cară: placă, cameră, alimentare 5 V/3 A, răcire. Independent de rețea, referința se **reînrolează în sala de susținere**, sub lumina de acolo ([D7](05-decizii.md)) | înainte de prima prezentare publică |

---

## B — Măsurători care lipsesc

| # | Măsurătoare | De ce e necesară |
|---|---|---|
| B1 | **Diferența de cosinus între cadre utilizabile și respinse** | justifică numeric selecția celui mai bun cadru; `spike/face_live.py` o raportează deja, rulează lipsește |
| B2 | **Latența pe etape în spike** (detecție, aliniere, embedding) | arată unde se duce timpul înainte de a optimiza ceva |
| B3 | **FAR / FRR pentru pragul calibrat** | `0.363` e valoarea publicată de autorul modelului, **nu** un număr de teză |
| B4 | **Baseline pe Pi: RAM, latență, FPS** | fără el Faza 4 nu are referință. Se măsoară **fără** streaming și **fără** scrierea fotografiilor; cele două scenarii se raportează separat |
| B5 | **`m_c`, `n_c`, `k_c` re-derivate pentru Cortex-A72** | metoda din lucrarea de referință se transferă, constantele nu |
| B6 | **Câștigul per etapă de optimizare** | un singur număr final arată un rezultat, nu o contribuție |
| B7 | **Regimul termic al plăcii cu răcire montată** | fără el nicio măsurătoare nu e validă. Măsurat pe 30 noiembrie 2026 **fără răcire**: 74 °C după 2 minute de `stress-ng --cpu 4`, praguri de throttling la 80 °C (soft) și 85 °C (hard). Se repetă după montarea ventilatorului: temperatură stabilizată la 10 minute, frecvență menținută, `get_throttled` = `0x0` |
| B8 | **Experimentul de control la 2 GB** | o rulare la finalul Fazei 4 cu `total_mem=2048`, ca afirmația „rulează și pe varianta de 2 GB" să fie măsurată, nu dedusă. Vezi [08-optimizare-faza4.md](08-optimizare-faza4.md) |
| B9 | **Energie per inferență** | opțional, cere wattmetru USB-C în linie (~50 lei). Fără el se raportează doar temperatura și utilizarea CPU — valid, dar mai slab pentru o lucrare de Edge AI |

---

## C — Limitări acceptate

| # | Limitare | De ce e acceptată |
|---|---|---|
| C1 | **Fără verificare de viu (anti-spoofing)** | o fotografie a unei persoane înrolate, ținută în fața camerei, produce `KNOWN`. Fără încuietoare ([D3](05-decizii.md)), atacul real e **suprimarea alertei**, nu intrarea. Repararea cere senzor de adâncime sau IR activ, adică altă lucrare. [D5](05-decizii.md) face atacul să lase urmă, păstrând fotografia pe termen scurt |
| C2 | **Profilul nu e recunoscut** | comportament corect al modelului, nu defect: `alignCrop` presupune ambii ochi vizibili. Rezolvat la nivel de arhitectură prin selecția celui mai bun cadru |
| C3 | **SQLite în loc de Firestore** | premisa e zero-cloud; o bază de date în cloud ar contrazice teza |
| C4 | **HTTP, nu HTTPS, pe LAN** | acceptabil pe rețeaua proprie pentru demonstrație, dar un dispozitiv din aceeași rețea ar putea citi token-ul. Din 30 noiembrie 2026 e **explicit în configurație**: `usesCleartextTraffic` pe Android și `NSAllowsLocalNetworking` pe iOS, fără care un build de release nu ajunge deloc la hub. De scris în lucrare ca limitare asumată, nu ca omisiune |
| ~~C5~~ | **REPARAT (24 nov 2026).** Trei rute întorceau rândul brut din repository (simulare, creare manuală, ștergere în masă). Toate trec acum prin `LogEntity.from_row` | închis |
| C6 | **`HTTPException` în straturile service** pentru utilizatori, camere și jurnal | `DetectionService` și `SnapshotRetentionService` sunt deja transport-agnostice; celelalte nu, deci nu sunt apelabile curat din bucla de pe Pi |
| C7 | **Retenția are mecanism, interfață și rută de citire, dar nu automatizare** | `DELETE /api/logs/`, ecranul `/cleanup`, măturătorul `SnapshotRetentionService` și, din 30 noiembrie 2026, `GET /api/logs/{id}/snapshot` există. Lipsește **doar** ceva care să apeleze măturătorul periodic. Până atunci un termen depășit cu fotografia încă prezentă e o stare reală, iar ecranul de eveniment o afișează ca atare în loc să pretindă o ștergere care nu a avut loc |
| C8 | **Nevalidat pe Raspberry Pi** | persistență după restart, comportament offline, wheel-uri ARM64, secretul JWT ca variabilă a serviciului. **Nu mai e blocat de lipsa hardware-ului** (placa configurată pe 30 noiembrie 2026) — rămâne blocat de răcire pentru partea de măsurători, dar validarea funcțională se poate face imediat |
| C9 | **Fără notificare push** | consecință directă a premisei zero-cloud: push real cere FCM sau APNs. Cu VPN, alerta se vede la deschiderea aplicației |
| C10 | **Fără retenție automată a rândurilor de jurnal** | ștergerea în masă e manuală. Fotografiile au măturător; rândurile nu |
| C11 | **Funcționează doar în condiții de lumină adecvată** ([A7](#a--decizii-în-așteptare), 30 noiembrie 2026) | consecința directă: pe întuneric camera dă cadre aproape negre, detectorul nu găsește nicio față, deci **nu se scrie niciun eveniment**. Sistemul nu poate deosebi „nu e nimeni" de „nu văd nimic", ceea ce contrazice principiul *fail-loud* din [D3](05-decizii.md) — tăcerea e exact ce principiul interzice. Mitigare recomandată, ieftină: o **gardă de luminanță** pe cadrul capturat (media canalului de gri sub un prag -> se emite un eveniment `DEGRADED` și o notificare „camera nu vede"), ca sistemul să declare starea de orbire în loc să tacă. Fără ea, limitarea trebuie scrisă în lucrare ca fereastră de nefuncționare, nu doar ca „necesită lumină" |
| C12 | **Înrolarea acceptă vectorul de la client** (30 noiembrie 2026) | `UserCreate.embedding` și `UserUpdate.embedding` primesc float-uri prin HTTP. Nu e o escaladare de privilegii — doar un ADMIN poate scrie, iar un ADMIN poate oricum înrola pe cine vrea — ci o abatere de arhitectură cu o consecință practică: nu există încă nicio cale prin care aplicația să înroleze o față. **Calea de închidere e decisă prin [D7](05-decizii.md)**: înrolarea se face din camera hub-ului, comandată din aplicație, deci vectorul se produce pe hub și câmpul iese din contractul public — fără rută multipart și fără suprafața de atac a încărcării de fișiere. Blocat de [A5](#a--decizii-în-așteptare), fiindcă hub-ul trebuie să aibă un model încărcat. Până atunci câmpul e singura cale prin care testele de detecție pot înrola fețe, deci nu se poate scoate izolat |
| C13 | **Orice cont autentificat vede fețele tuturor persoanelor înrolate** ([D6](05-decizii.md), 30 noiembrie 2026) | consecința directă și cerută a D6: aplicația trebuie să arate fața oricui trece pe lângă o cameră, înrolat sau nu. Deci sunt **date biometrice despre terți**, nu doar despre străini, iar promovarea cuiva la `APP_USER` devine o decizie despre acces la datele celorlalți locatari, nu despre comoditate. Ce limitează expunerea e **retenția**, nu accesul: fotografia unei persoane identificate are termen scurt ([D5](05-decizii.md)), deci jurnalul nu devine o arhivă permanentă a mișcărilor gospodăriei — fără D5, D6 ar fi inacceptabilă. Alternativa respinsă (alertele plus evenimentele proprii) e documentată în D6 și se reactivează cu o modificare în `journal_scope`. De apărat explicit în capitolul de protecția datelor, nu de ocolit |

---

## Riscul principal

**Nu mai e lipsa hardware-ului.** Placa a fost cumpărată și configurată pe
30 noiembrie 2026 — cu șase săptămâni avans față de ținta de „mijlocul lui
ianuarie 2027" stabilită anterior ca limită pentru a avea margine reală.

Lanțul critic rămas:

```
răcire activă montată -> wheel-uri ARM64 validate -> pipeline pe Pi
-> BASELINE (B4) -> Faza 4 în 4 etape măsurate -> campanie finală -> scris
```

**Prima verigă e acum răcirea.** Măsurat pe placă goală: 74 °C după 2 minute de
încărcare pe 4 nuclee, cu throttling începând la 80 °C. La inferență continuă
placa va depăși sigur pragul, iar o măsurătoare făcută în throttling nu e
comparabilă cu una făcută la 1.5 GHz. Carcasă sau radiator cu ventilator,
40-70 lei, este o **condiție de validitate experimentală**, nu un accesoriu.

Alimentarea nu e un risc: `vcgencmd get_throttled` a răspuns `0x0` înainte și
după 2 minute de `stress-ng --cpu 4` cu încărcătorul existent, deci sursa
oficială nu a fost necesară. Se reverifică după conectarea camerei USB, care
adaugă 200-500 mA.

**Riscul secundar, necontrolabil:** wheel-urile PyTorch pe ARM64. Placa are
4 GB, deci presiunea de memorie la instalare e mai mică decât se estimase.
Primul lucru care se face pe Pi este `pip install torch`. Dacă eșuează,
alternativa e ONNX Runtime pentru baseline, care are wheel-uri ARM64 fiabile și
consum mult mai mic — dar schimbă definiția baseline-ului, deci e o decizie de
luat atunci, cu datele în față.

## Lucrarea scrisă

**Zero pagini.** Nu există niciun `.tex`, `.docx` sau `.odt` în repo.

Capitolele care **nu** depind de măsurători se pot scrie de pe acum, din
`docs/` și din jurnalul de lucru: stadiul domeniului, arhitectura, metodologia
de măsurare, protecția datelor, limitările.

Dacă tot scrisul se lasă pe iunie 2027, iunie devine singurul punct de eșec al
proiectului — și e exact luna în care apar cele mai multe surprize la
măsurători.
