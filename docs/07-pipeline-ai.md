# Pipeline-ul AI

Starea: **validat pe laptop (Etapa A)**. Nimic nu rulează încă pe Raspberry Pi.

## Mediul separat

`.venv-ai` e separat de `.venv` al backendului, cu Python 3.12.0, numpy 2.5.5 și
opencv-python 5.1.0.

Motivul separării: `backend/requirements.txt` trebuie să rămână reproductibil pe
ARM64. Dacă dependențele de experiment ar intra acolo, instalarea pe Pi ar
deveni un pariu.

## Modelele din spike

Descărcate și validate din OpenCV Zoo de `spike/download_models.py`, care
**validează** după descărcare în loc să eșueze mai târziu la încărcare:

| Model | Rol | Dimensiune |
|---|---|---|
| YuNet | detector de față | 232.589 B |
| SFace | extractor de embedding | 38.696.353 B |

Ambele sunt ignorate de git (38 MB).

Atenție la OpenCV 5.1: `cv2.FaceDetectorYN` și `cv2.FaceRecognizerSF` există;
`cv2.objdetect` **nu**. Avertismentul „Targets are not supported by the new
graph engine for now" la încărcare e inofensiv.

## Lanțul validat fără cameră

| Verificare | Rezultat |
|---|---|
| cadru gol | nicio față detectată |
| `alignCrop` | **112×112×3 uint8**, exact normalizarea din specificație |
| `feature` | `(1,128)` float32 |
| cosinus cu sine | 1.0 |
| gardă pentru vector nul | 0.0 |
| **două imagini de zgomot pur** | **cosinus 0.78** |

Ultima linie e cea importantă: două imagini de zgomot pur, fără nicio față, se
„aseamănă" la 0.78. De aceea **poarta de detecție nu e o optimizare, ci garanția
că intrarea e o față.** Fără ea, pipeline-ul ar produce potriviri încrezătoare
pentru orice.

## Două observații din testarea manuală

### Detectează fețe în fotografii

Comportament **corect**: nu există verificare de viu. În sistemul de după
[decizia D3](05-decizii.md) consecința nu e intrarea neautorizată (nu există
încuietoare), ci **suprimarea alertei**: o poză a unei persoane înrolate face
hub-ul să scrie `KNOWN` în loc de `INTRUDER`.

Documentat ca limitarea C1, cu model de atac explicit. Nu se repară:
anti-spoofing-ul cere senzor de adâncime sau IR activ, adică altă lucrare.

Această observație a motivat [decizia D5](05-decizii.md): fotografia persoanei
cunoscute se păstrează pe termen scurt, exact ca atacul să lase urmă.

### Profilul nu e recunoscut

Comportament **corect**, nu defect. `alignCrop` presupune ambii ochi vizibili,
modelul e antrenat pe fețe aproximativ frontale, iar detectorul slăbește peste
±45-60°.

Observația **validează arhitectura în trei etape** de mai jos.

## Arhitectura în trei etape (Faza 3)

```
poartă de mișcare        diferență de cadre pe imagine redusă la gri
                         2-5 ms, rulează la rata completă de cadre
        |
        v
detecție de față         doar pe cadrele cu mișcare
        |
        v
embedding                doar pe cadrul cu frame_quality maxim
                         per persoană urmărită
```

Etapa 3 rezolvă **din design** două probleme simultan:

1. O persoană care traversează cadrul nu mai produce 300 de evenimente
   identice. O persoană = o urmărire = un eveniment.
2. Embedding-ul nu se calculează pe un cadru de profil sau neclar, care sunt
   exact cadrele nerecunoscibile.

## Selecția celui mai bun cadru

`pose_from_landmarks()` și `frame_quality()` din `spike/face_live.py` sunt scrise
ca funcții de modul importabile, pentru tracker-ul din Faza 3. **Niciun model
suplimentar, nicio inferență suplimentară** — folosesc doar cele 5 repere pe
care detectorul le întoarce deja.

### Validate pe geometrie construită

| Intrare | Yaw | Roll |
|---|---|---|
| nas centrat | 0.00 | — |
| nas la 20 px, interocular 80 px | **exact 0.25** | — |
| cap înclinat 20° | 0.00 | 19.9° |
| repere degenerate | 1.00 | — |

Separarea yaw/roll e esențială: **`alignCrop` elimină roll-ul, nu yaw-ul.** Un
cap înclinat se corectează; un cap întors nu.

### `frame_quality` este multiplicativ, nu o medie

| Cadru | Scor |
|---|---|
| frontal, clar, mare | 0.96 |
| frontal, clar, mic (60 px) | 0.52 |
| mare și clar, dar **profil** | **0.17** |
| mare și frontal, dar **neclar** | 0.24 |

O medie ar fi ales cadrul de profil ca „cel mai bun" și ar fi calculat
embedding-ul exact pe cadrul nerecunoscibil. Produsul face ca un singur factor
prost să descalifice cadrul, care e comportamentul corect.

## Constante din spike

| Constantă | Valoare | Note |
|---|---|---|
| `SFACE_COSINE_THRESHOLD` | 0.363 | valoarea publicată de autorul modelului, **punct de plecare, nu număr de teză** |
| `MIN_USEFUL_FACE_WIDTH` | 112 | sub asta, imaginea se mărește artificial |
| `BLUR_WARNING_THRESHOLD` | 80.0 | varianța Laplacianului |
| `FRONTALITY_WARNING_THRESHOLD` | 0.18 | |

Pragul **trebuie recalibrat** cu FAR/FRR măsurate pe date proprii. Vezi
[măsurătoarea B3](10-puncte-deschise.md).

## Detalii de implementare

Cosinusul se calculează cu numpy, **nu** cu `recognizer.match`. Motivul: aceasta
e aritmetica pe care o face `matching.py`, și e operația a cărei înlocuire în
C++ trebuie dovedită numeric echivalentă în Faza 4. Dacă s-ar folosi funcția
bibliotecii, nu ar exista un punct de comparație în cod propriu.

Camera se deschide pe Windows cu `CAP_DSHOW` **întâi**: MSMF blochează sau
eșuează frecvent pe camerele încorporate, iar simptomul arată exact ca „nu
există cameră".

Nimic nu se scrie pe disc. Taste: SPACE captează referința, R o uită, Q sau ESC
ies.

Sumarul rulării raportează cosinusul mediu **separat pe cadre utilizabile și
respinse**, plus diferența dintre ele. Diferența aceea este măsurătoarea B1.

## Decizia asupra modelului

**Greutăți preantrenate. Nu se antrenează nimic local.** Se modifică exclusiv
calea de inferență. Contribuția e optimizarea de nivel jos, consecvent cu
lucrarea de referință, care e despre CONVGEMM și micro-kernele, nu despre
antrenare.

**Constrângere obligatorie asupra arhitecturii:** modelul trebuie să aibă
convoluții standard 3×3 și 1×1, cu BatchNorm și ReLU — familia ResNet.

**Se exclud MobileNet și MobileFaceNet.** Convoluțiile separabile pe adâncime
sunt limitate de lățimea de bandă a memoriei, nu de calcul: nu câștigă nimic din
CONVGEMM, din cache blocking sau din micro-kernele vectorizate, și ar pierde
posibilitatea de a se sprijini pe lucrarea de referință.

**Tiny-ResNet este o arhitectură, nu un model.** Fără greutăți antrenate produce
vectori de 128 de numere care arată plauzibil și nu înseamnă nimic.

Candidatul recomandat: ArcFace / IResNet din InsightFace. Checkpoint-ul exact e
încă de ales.
