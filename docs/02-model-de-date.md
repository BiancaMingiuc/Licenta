# Modelul de date

Baza de date este **SQLite**, nu Firestore. Specificația inițială prevedea
Firebase Firestore; alegerea s-a schimbat pentru că premisa proiectului este
zero-cloud, iar o bază de date în cloud ar contrazice exact teza. SQLite
rulează pe Pi, într-un fișier, fără rețea.

Fișierul: `backend/data/` (ignorat de git).

## Tabele

### `users` — whitelist-ul și conturile

| Coloană | Tip | Note |
|---|---|---|
| `id` | TEXT | UUID |
| `hub_id` | TEXT | tenant-ul; vine din JWT la scriere |
| `name` | TEXT | numele afișat |
| `email` | TEXT | null pentru `PHYSICAL_ONLY` |
| `password_hash` | TEXT | bcrypt; null dacă nu are acces în aplicație |
| `role` | TEXT | `ADMIN` / `APP_USER` / `PHYSICAL_ONLY` |
| `has_app_access` | INTEGER | derivat din rol |
| `embedding` | TEXT | vectorul facial, JSON |
| `allowed_cameras` | TEXT | listă JSON de `camera_id` |

`embedding` stochează vectorul, **nu fotografia**. Fotografia de înrolare se
aruncă imediat după calcul. Un vector nu e reversibil într-o față.

### `cameras` — registrul zonelor supravegheate

| Coloană | Tip | Note |
|---|---|---|
| `camera_id` | TEXT | identificator imutabil, unic în hub |
| `hub_id` | TEXT | tenant-ul |
| `name` | TEXT | eticheta umană, editabilă |
| `kind` | TEXT | `USB` / `CSI` / `RTSP` |
| `source` | TEXT | indexul, nodul sau URL-ul; poate fi null |
| `enabled` | INTEGER | dezactivată rămâne în registru |

O cameră dezactivată **rămâne în registru și rămâne atribuibilă**. Dacă ar
dispărea, o detecție de la ea ar fi clasificată `CAMERA_UNKNOWN` în loc de
`CAMERA_DISABLED`, iar jurnalul ar atribui greșit cauza.

### `logs` — jurnalul de supraveghere

| Coloană | Tip | Note |
|---|---|---|
| `id` | TEXT | UUID |
| `hub_id` | TEXT | tenant-ul |
| `camera_id` | TEXT | zona; textual, nu cheie străină |
| `user_id` | TEXT | null pentru persoane neidentificate |
| `user_name` | TEXT | **derivat la scriere**, nu primit de la client |
| `status` | TEXT | unul din cele 7 motive |
| `timestamp` | TEXT | ISO-8601 UTC, **generat de server** |
| `snapshot_path` | TEXT | calea fotografiei; nu se expune niciodată prin API |
| `snapshot_expires_at` | TEXT | termenul de ștergere (D5); null = fără expirare automată |

`timestamp` e generat de server tocmai ca un client să nu poată antedata un
eveniment într-un jurnal de audit.

`user_name` e derivat din persoana referită, deci jurnalul nu poate numi
altcineva decât persoana la care arată.

## Invarianții jurnalului

Patru reguli care nu sunt validări cosmetice, ci garanții de care depinde
capitolul de evaluare al lucrării.

### 1. Coerența status–identitate

`KNOWN` și `UNEXPECTED_ZONE` **cer** `user_id`. Toate celelalte motive îl
**refuză** (422).

Regula trăiește în `describe_identity_conflict` din
`backend/app/schemas/detection_schema.py`, lângă vocabular, ca orice scriitor
al jurnalului să se supună aceleiași reguli — inclusiv bucla din proces de pe
Pi, care nu trece prin HTTP.

Funcția **întoarce un mesaj** în loc să arunce o excepție, exact pentru că o
`HTTPException` nu are sens în bucla aceea. Stratul HTTP transformă mesajul în
422; bucla îl scrie în log și continuă.

Rândul care a motivat regula a apărut în dezvoltare:
`status=INTRUDER, user_name=Bianca`. E autocontradictoriu — `INTRUDER` înseamnă
prin definiție o persoană neidentificată — și corupe evaluarea: numărarea
alertelor de intrus ar include un eveniment cu subiect cunoscut.

### 2. `since` inclusiv, `before` exclusiv

Intervalele adiacente nici nu se suprapun, nici nu lasă găuri. Un interval
inversat produce **422, nu o pagină goală**. O pagină goală s-ar citi ca „nu a
fost activitate în perioada asta", adică o afirmație falsă despre jurnal.

### 3. Filtrele și `total` descriu aceeași mulțime

O listare care filtrează rândurile dar numără tot jurnalul arată corect pe
prima pagină și minte despre câte pagini există.

Consecință exploatată de ecranul de retenție: ștergerea în masă folosește
**același cod de filtrare** ca listarea, deci listarea cu aceleași filtre
previzualizează exact ce se va șterge.

### 4. Fail-loud: 7 motive, 3 rezultate

| Motiv | Rezultat | De ce |
|---|---|---|
| `KNOWN` | KNOWN | persoană așteptată, în zona ei |
| `INTRUDER` | ALERT | față nerecunoscută |
| `UNEXPECTED_ZONE` | ALERT | persoană identificată, zonă neașteptată |
| `EMPTY_WHITELIST` | ALERT | nimeni înrolat; orice față e necunoscută prin definiție |
| `CAMERA_UNKNOWN` | FAULT | eroare de configurare |
| `CAMERA_DISABLED` | FAULT | administratorul a oprit camera intenționat |
| `DEGRADED` | FAULT | baza de date indisponibilă, model căzut, vector invalid |

`EMPTY_WHITELIST` e ALERT, nu FAULT, și e o alegere fail-loud deliberată: o
instalare nouă care păzește o casă goală trebuie să alerteze pentru **oricine**
apare, nu să tacă pentru că nu s-a înrolat încă nimeni. Tăcerea ar fi
comportamentul periculos.

`CAMERA_DISABLED` e FAULT, nu ALERT: administratorul a oprit camera intenționat,
deci o alertă de intrus ar fi un fals pozitiv. Se raportează totuși, fiindcă o
buclă care trimite cadre de la o cameră dezactivată înseamnă configurație
inconsistentă.

Separarea ALERT/FAULT contează pentru destinatari diferiți: prima e un semnal de
securitate, a doua e mentenanță. Dacă ar fi una, o cameră defectă ar produce
notificări care arată ca tentative de intrare, iar utilizatorul ar învăța să le
ignore — exact comportamentul care face un sistem de alertare inutil.

## Migrări

`backend/app/config/database.py` ține o listă de tuple
`(versiune, descriere, (instrucțiuni...))`. Versiunea curentă: **5**.

`LATEST_SCHEMA_VERSION` e calculată automat din listă, deci nu există riscul de
a uita să actualizezi o constantă separată.

| Versiune | Ce aduce |
|---|---|
| 1 | `users`, `logs` |
| 2 | `password_hash` pe `users` |
| 3 | entitatea `cameras`, permisiuni per cameră, `snapshot_path` pe `logs` |
| 4 | reconstrucția ambelor tabele; toate identificatorii și etichetele trec în engleză |
| 5 | `snapshot_expires_at` pe `logs` plus indexul parțial al măturătorului (decizia D5) |

`CREATE TABLE IF NOT EXISTS` nu e suficient: când tabela există deja dar are
altă formă, instrucțiunea reușește fără să schimbe nimic, iar codul crapă mai
târziu pe o coloană lipsă.

SQLite nu suportă `ALTER TABLE` pentru schimbarea unei constrângeri, de unde
reconstrucția din migrarea 4: tabelă nouă, copiere, redenumire.

O migrare lansată **nu se mai editează niciodată**. Migrarea 4 redenumește
datele semănate de migrarea 3 în loc să modifice migrarea 3.

Adăugarea unei coloane care acceptă null (migrarea 5) nu cere reconstrucție, iar
rândurile existente primesc corect null.
