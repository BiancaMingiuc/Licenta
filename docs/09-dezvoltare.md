# Dezvoltare

Rădăcina repo-ului: `C:\Users\bianc\Desktop\Licenta`

## Pornire: două ferestre PowerShell

**Fereastra 1 — backendul:**

```powershell
cd C:\Users\bianc\Desktop\Licenta\backend
& "C:\Users\bianc\Desktop\Licenta\.venv\Scripts\python.exe" -m uvicorn main:app --reload --port 8000
```

**Fereastra 2 — aplicația:**

```powershell
cd C:\Users\bianc\Desktop\Licenta\frontend
npx expo start --web
```

Documentația API interactivă: `http://localhost:8000/docs`

## Testare end-to-end cu camera laptopului

Fluxul de mai jos folosește camera locală, YuNet/SFace și API-ul backendului:
înrolează un embedding pentru o persoană `MONITORED`, apoi trimite cadrele
selectate la `/api/detection/evaluate`. Backendul salvează embeddingul și
evenimentele în baza locală; pentru fiecare cadru evaluat, scriptul salvează
crop-ul feței ca JPEG și trimite calea lui. Nu se salvează cadrul complet.

1. Pornește backendul și aplicația, apoi autentifică-te ca `ADMIN`.
2. În **Cameras**, verifică o zonă activă și notează `camera_id` (de exemplu
   `cam_entrance`).
3. Dacă modelele lipsesc, descarcă-le din rădăcina repository-ului:

   ```powershell
   cd C:\Users\bianc\Desktop\Licenta
   & ".\.venv-ai\Scripts\python.exe" spike\download_models.py
   ```

4. Rulează scriptul cu mediul AI activ. Introdu emailul și parola de admin
   când ți se cer:

   ```powershell
   & ".\.venv-ai\Scripts\python.exe" spike\face_e2e.py --camera-id cam_entrance --name "Test Person"
   ```

   Folosește ID-ul zonei tale în loc de `cam_entrance`. Pentru o altă cameră
   conectată, încearcă `--camera-index 1`.
5. Confirmă că ai dreptul/consimțământul pentru înrolare, privește camera și
   apasă **E**. Apoi apasă **D** pentru a clasifica un cadru și a scrie un
   eveniment cu fotografia feței atașată. Poți încerca un alt cadru/o altă
   persoană pentru rezultatul necunoscut; **Q** închide fereastra.
6. Reîmprospătează **Journal**, deschide evenimentul și vezi fotografia în
   detalii. Crop-urile sunt salvate implicit în `backend/data/snapshots`. Dacă
   backendul folosește `SNAPSHOT_DIR`, transmite același director scriptului
   prin `--snapshot-dir`.
7. Fotografia unei persoane identificate expiră conform politicii backendului
   (implicit 24 de ore); fotografia unei persoane neidentificate rămâne până
   când un administrator o șterge. Șterge persoana de test și evenimentele
   după verificare.

Acesta este un test end-to-end al capturii, embeddingului, înrolării prin API,
clasificării, fotografiei și jurnalului, nu o buclă de supraveghere continuă.
Înrolarea direct din interfața web și conectarea permanentă a camerei la
backend nu sunt
încă implementate. Scriptul se află în `spike/face_e2e.py`.

## Cele trei medii virtuale

| Mediu | Pentru ce |
|---|---|
| `.venv` | backendul; `requirements.txt` trebuie să rămână reproductibil pe ARM64 |
| `.venv-ai` | experimentele cu OpenCV și modelele; nu intră în requirements-ul backendului |
| `node_modules` | frontendul |

## Teste

**Toate testele backend** (130, ~15 s):

```powershell
cd C:\Users\bianc\Desktop\Licenta\backend
& "C:\Users\bianc\Desktop\Licenta\.venv\Scripts\python.exe" -m unittest discover -s tests -t .
```

**Un singur fișier** — calea mai ușoară când memoria e puțină:

```powershell
& "C:\Users\bianc\Desktop\Licenta\.venv\Scripts\python.exe" -m unittest tests.test_journal -v
```

| Fișier | Ce fixează |
|---|---|
| `test_auth.py` | autentificare, JWT, bcrypt |
| `test_people.py` | whitelist, roluri, zone |
| `test_cameras.py` | registrul de camere, regulile formularului |
| `test_journal.py` | filtre, paginare, un eveniment, scurgerile de rând brut |
| `test_detection.py` | clasificarea fail-loud, politica foto |
| `test_snapshots.py` | retenția D5, măturătorul, garda de cale |
| `test_migrations.py` | migrările, versiunea schemei |
| `test_api.py` | contractul general |

**Verificări frontend:**

```powershell
cd C:\Users\bianc\Desktop\Licenta\frontend
npx tsc --noEmit
npx expo export -p web
```

A doua nu e redundantă: prinde erori de graf de import și de rutare pe care
`tsc` nu le vede.

## Variabile de mediu

| Variabilă | Implicit | Ce face |
|---|---|---|
| `ACCESS_CONTROL_JWT_SECRET` | — | secretul de semnare a token-ului; pe Pi se setează ca variabilă a serviciului |
| `SNAPSHOT_RETENTION_HOURS_IDENTIFIED` | `24` | câte ore se ține fotografia unei persoane identificate (D5) |
| `SNAPSHOT_DIR` | `backend/data/snapshots` | singurul director din care măturătorul are voie să șteargă |

## Capcane PowerShell întâlnite

Toate acestea au costat timp real.

**`2>nul` nu funcționează.** Este sintaxă `cmd`. În PowerShell e interpretat ca
redirectare într-un fișier numit `nul`. Folosește
`-ErrorAction SilentlyContinue`.

**`Select-String -Path` sare peste fișiere cu `[id]` în nume, în silență.**
Parantezele drepte sunt metacaractere de potrivire. Folosește `-LiteralPath`.

**Diacriticele românești se citesc greșit fără encoding explicit.** Pentru
`CONTEXT_PROIECT_LICENTA.md`:

```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Get-Content CONTEXT_PROIECT_LICENTA.md -Encoding UTF8
```

**`--` nu e permis în comentarii XML sau HTML.** Lovit o dată în pagina de
prezentare.

## Capcane de cod întâlnite

**Numărarea rutelor prin `app.routes` subnumără.** Această versiune de FastAPI
păstrează routerele incluse ca obiecte `_IncludedRouter` în loc să le
aplatizeze. Sursa autoritativă e schema OpenAPI:

```powershell
& "...\.venv\Scripts\python.exe" -c "from main import app; print(len(app.openapi()['paths']))"
```

**Ordinea rutelor contează.** `/filter-options` trebuie declarată **înaintea**
lui `/{doc_id}`.

**`POST /api/simulation/detection` răspunde 201, nu 200.** A costat deja două
presupuneri greșite în teste.

**Camera pe Windows: `CAP_DSHOW` întâi.** MSMF blochează sau eșuează frecvent pe
camerele încorporate, iar simptomul arată exact ca „nu există cameră".

**OpenCV 5.1:** `cv2.FaceDetectorYN` și `cv2.FaceRecognizerSF` există,
`cv2.objdetect` nu.

## Fișiere care nu intră niciodată în git

```
.venv/              mediul backendului
.venv-ai/           mediul AI (regula .venv/ NU îl acoperă)
/spike/models/      38 MB de greutăți ONNX
/spike/faces/       fotografii faciale de test — date personale biometrice
backend/data/       baza de date
frontend/dist/      build-ul web
node_modules/
```

Verificare: `git check-ignore -v <cale>`

## Regula de commit

**Doar utilizatoarea face commit.** Niciun commit automat.
