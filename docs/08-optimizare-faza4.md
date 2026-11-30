# Faza 4 — optimizarea hardware (nucleul științific)

Stare: **neîncepută**. Ce există: bibliografia verificată, platforma de
măsurare stabilită și citită de pe placă, și ordinea de lucru.

## Regula care nu se încalcă

**Baseline-ul se măsoară înainte de prima linie de C/C++.** Dacă lipsește,
Faza 4 nu are referință și capitolul științific nu există. „E de 6 ori mai
rapid" nu înseamnă nimic fără numărul de la care s-a plecat și fără dovada că
rezultatul numeric e același.

Baseline-ul se măsoară **fără streaming video și fără scrierea fotografiilor**.
Cele două scenarii se măsoară și se raportează separat, altfel nu se poate
spune care cost aparține inferenței.

`backend/app/services/matching.py` e baseline-ul în Python pur pentru
similaritatea cosinus și e marcat **do not optimize**.

## Platforma de măsurare

Stabilită pe 30 noiembrie 2026, citită direct de pe placă, nu din fișa tehnică.

| Element | Valoare | Cum s-a verificat |
|---|---|---|
| Placă | Raspberry Pi 4 Model B **rev 1.2** | cod de revizie `c03112` |
| Memorie | **4 GB** LPDDR4 | nibble-ul de memorie `c` din codul de revizie; `free -h` = `3.7Gi` |
| SoC | Broadcom BCM2711, 4 × **Cortex-A72** @ 1.5 GHz | `/proc/cpuinfo` |
| Cache | L1d 32 KB / nucleu, L2 1 MB partajat | `lscpu` |
| Vârf aritmetic teoretic | 8 FLOP/ciclu/nucleu × 1.5 GHz × 4 = **48 GFLOPS** fp32 | derivat: FMLA NEON pe 4 × fp32 |
| Bandă de memorie | ~6.4 GB/s teoretic, partajată cu GPU-ul | magistrală LPDDR4 pe 32 de biți |
| Sistem | Raspberry Pi OS Lite 64-bit (Debian Trixie), headless | — |

**Măsurătorile rulează pe 4 GB nativ, fără `total_mem`.** Limitarea artificială
a memoriei a fost evaluată și respinsă: trei din patru optimizări (cache
blocking, micro-kernel NEON, fuziune) nu depind de cantitatea de RAM, iar la
2 GB cu PyTorch încărcat apare risc de paginare pe cardul microSD, care ar
polua exact baseline-ul. Metrica de memorie este **peak RSS măsurat**, nu
absența unui OOM.

Platforma nu are accelerator utilizabil pentru inferență. GPU-ul VideoCore VI
există fizic, dar nu are suport în niciun framework de deep learning, vârful
său aritmetic e în același ordin de mărime cu cel al celor patru nuclee NEON,
iar memoria e partajată. **Optimizarea pe CPU nu e o alegere de compromis, e
singura cale de accelerare disponibilă** — ceea ce e reprezentativ pentru
clasa dispozitivelor edge comerciale. Acest paragraf răspunde direct obiecției
„nu are sens fără GPU".

### Protocolul de validitate al unei măsurători

Fără el, numerele nu sunt comparabile între ele. Firmware-ul Pi-ului reduce
singur frecvența la 80 °C (soft) și 85 °C (hard), **silențios**: nicio eroare,
niciun mesaj în jurnal, doar cod care rulează mai lent.

```
1. răcire activă montată și pornită
2. sudo cpufreq-set -g performance        # frecvență fixă, 1.5 GHz
3. 3 minute de încălzire, până se stabilizează temperatura
4. vcgencmd get_throttled                # trebuie 0x0
5. se rulează măsurătoarea
6. vcgencmd get_throttled                # trebuie ÎN CONTINUARE 0x0
7. se notează în tabel temperatura și frecvența
```

Dacă pasul 6 nu răspunde `0x0`, măsurătoarea se aruncă și se repetă. Fără
pasul 6 e posibil să compari baseline-ul la 1.5 GHz cu versiunea optimizată la
1.2 GHz, caz în care o parte din accelerația raportată vine din temperatură,
nu din NEON.

Propoziția care apără rezultatele în lucrare: *toate măsurătorile au fost
efectuate cu frecvența fixată la 1.5 GHz prin guvernatorul `performance`, după
stabilizare termică, iar absența limitării termice sau de tensiune a fost
verificată prin `vcgencmd get_throttled` înainte și după fiecare serie.*

**Nu se face overclock.** Ar face neclar de unde vine câștigul.

### Experimentul de control la 2 GB

O singură rulare, **la finalul Fazei 4**, după ce motorul C++ e gata:
`total_mem=2048` în `/boot/firmware/config.txt` -> reboot -> se verifică
`free -h` = `1.8Gi` -> se rulează pipeline-ul complet -> se notează peak RSS și
latența -> se scoate linia -> reboot. ~15 minute.

Abia după el se poate scrie în lucrare că sistemul rulează și pe varianta de
2 GB a plăcii: ca rezultat **măsurat**, nu dedus. Se raportează ca experiment
de control.

## Ordinea obligatorie

```
1. punte Cython
2. port C++ scalar, cu echivalență numerică DOVEDITĂ
3. IM2COL pe blocuri (CONVGEMM)        -> măsurat separat
4. cache blocking pentru Cortex-A72    -> măsurat separat
5. micro-kernel NEON 8x8               -> măsurat separat
6. fuziune BatchNorm + ReLU            -> măsurat separat
7. campania finală de măsurători
```

Fiecare etapă se măsoară separat. Un singur număr la final ar arăta un
rezultat, nu o contribuție: contribuția e să arăți **cât aduce fiecare
optimizare**, inclusiv dacă una aduce mai puțin decât se aștepta.

### 1. Optimizarea amprentei de memorie — IM2COL pe blocuri

IM2COL clasic materializează matricea transformată întreagă înainte de GEMM.
CONVGEMM o transformă pe blocuri, deci matricea intermediară nu există niciodată
complet.

**Atenție la formularea din lucrare: aici nu se poate invoca un OOM.** Pentru
intrare 112×112×3 și batch 1, cel mai mare strat dă
`(3·3·64) × (112·112) × 4 B ≈ 28.9 MB` — nu produce epuizare de memorie pe
nicio variantă de Pi. Lucrarea de referință raportează presiune de memorie
pentru ResNet-50 la 224×224 **cu batch-uri mari**, unde matricea ajunge la
sute de MB per strat. Transferul acelui argument la acest proiect ar fi o
afirmație nesusținută de cifre.

Câștigul real de memorie al Fazei 4 e în altă parte și e mai mare: **eliminarea
runtime-ului Python + PyTorch**, care ocupă singur 400-700 MB RSS, înlocuit cu
un motor C++ de ordinul a 20-50 MB. Asta se raportează ca reducere măsurată de
amprentă, cu peak RSS înainte și după, nu ca OOM evitat.

Pentru CONVGEMM în sine, metricile corecte sunt **peak RSS** și **traficul de
memorie** (bytes mutați per inferență), nu absența unei erori.

### 2. Cache blocking

Pașii buclelor (`m_c`, `n_c`, `k_c`) se ajustează ca blocurile să intre exact în
cache-urile Cortex-A72: **L1d 32 KB, L2 1 MB partajat**.

**Metoda se transferă; constantele nu.** Valorile din lucrarea de referință sunt
pentru alt procesor și trebuie **re-derivate** pentru A72.

### 3. Vectorizarea micro-kernelului

Operații scalare înlocuite cu intrinseci ARM NEON (SIMD), pe un bloc de
registre **m_r × n_r = 8 × 8**.

Neverificat: dacă lucrarea de referință folosește tot un bloc 8×8.

### 4. Fuziunea de straturi

BatchNorm și ReLU integrate direct în micro-kernelul de convoluție, ca
rezultatul intermediar să nu mai facă un drum prin memorie.

## Bibliografia verificată

Verificată prin căutare și prin două descărcări de pagini arXiv, nu din
memorie.

**Lucrarea de referință principală:**
Castelló, Barrachina, Dolz, Quintana-Ortí, San Juan,
*High Performance and Energy Efficient Inference for Deep Learning on ARM
Processors*, **arXiv:2105.09187** (2021).
Model: **ResNet-50 v1.5** pe ImageNet/MLPerf v1.0.
Hardware: **Carmel ARMv8.2** (Jetson AGX Xavier).

**Lucrarea fondatoare pentru CONVGEMM:**
San Juan et al., **arXiv:2005.06410** (2020).
Modele: AlexNet, ResNet-50, VGG16.
Hardware: **Cortex-A57** (Jetson TX2).

**Codul lor este public:** PyDTNN, `github.com/hpca-uji/PyDTNN`, licență
**GPL v3.0**. Conține IM2COL pe blocuri în rutinele de împachetare BLIS,
selecția parametrilor de cache, micro-kernele NEON și fuziunea de straturi.
Folosesc Python + **Cython** + NEON, exact stiva acestui proiect.

**Atenție la licență:** copierea codului face lucrarea derivată și deci GPL.
Inspirația nu. Diferența trebuie respectată și menționată.

## Ce se poate pregăti pe laptop

Strategia rămâne valabilă și după ce placa a fost cumpărată (30 noiembrie 2026):
dezvoltarea pe x86 e mult mai rapidă decât pe Pi, iar placa se folosește pentru
măsurători, nu pentru editare de cod.

Portul C++ **scalar**, puntea Cython, IM2COL pe blocuri și cache blocking-ul se
scriu și se validează pe x86: laptopul nu are NEON, dar are aceeași aritmetică
în virgulă mobilă, deci echivalența numerică se poate dovedi acolo. Doar
micro-kernelul se rescrie în NEON la final.

Asta de-riscă substanțial faza, fiindcă partea grea nu mai e „scriu C++ pentru
prima dată, direct pe un Pi lent".

Se face **după** baseline, ca să nu se strice metodologia.

## Măsurătorile care trebuie raportate

| Metrică | Unde |
|---|---|
| latența pe inferență | metrica principală, per etapă de optimizare |
| FPS în bucla completă | derivat; separat cu și fără streaming |
| GFLOPS atinși, % din cei 48 teoretici | **explică de ce** a scăzut latența |
| peak RSS | per etapă; `/usr/bin/time -v`, câmpul *Maximum resident set size* |
| rata de cache miss (L1d, L2) | dovedește că cache blocking-ul funcționează; `perf stat` |
| trafic de memorie (bytes/inferență) | dovedește că fuziunea BN+ReLU funcționează |
| temperatură stabilizată și frecvență | condiție de validitate, raportată cu fiecare serie |
| energie per inferență (W × s) | opțional, cere wattmetru USB-C în linie |
| echivalența numerică | față de baseline-ul Python, per etapă |
| FAR / FRR | pentru pragul calibrat |

Ultima linie nu e o metrică de performanță, dar fără ea lucrarea ar putea arăta
o accelerare obținută prin pierdere de acuratețe.

### Regimul termic ca rezultat, nu doar ca obstacol

Optimizările reduc numărul de instrucțiuni și, mai important, numărul de accese
la DRAM — iar un acces la DRAM costă cu două ordine de mărime mai multă energie
decât o operație în registru. Deci motorul C++ nu e doar mai rapid, e **mai
rece la același FPS**. Se raportează în două scenarii distincte:

| Scenariu | Ce se compară |
|---|---|
| **La saturație** | fiecare versiune rulează cât poate: FPS, temperatură stabilizată, timp până la throttling |
| **La FPS fix** (ex. 10 FPS, cerința reală a controlului de acces) | nuclee necesare, utilizare CPU, temperatură stabilizată, energie per inferență |

Scenariul la FPS fix e cel relevant pentru un dispozitiv care stă 24/7 într-o
casetă neventilată, și e o extensie proprie: lucrarea de referință raportează
performanță aritmetică, nu comportament termic pe platformă constrânsă.
