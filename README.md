# Digital Footprint Finder

Digital Footprint Finder helps people explore their public digital footprint from one place. Search for email addresses in breach data, look for username profiles across supported sites, gather public phone-number details, or find visually similar images and related pages. The project is a React web app backed by a Node.js API.

## Features

- **Email search:** checks breach analytics through XposedOrNot.
- **Username search:** runs Sherlock against its supported sites.
- **Phone search:** runs PhoneInfoga to return number details and public search links.
- **Image search:** uploads an image to Yandex using Puppeteer and collects related pages and similar images.

Search results come from external services and may be incomplete or inaccurate. Only search for information you are authorized to look up.

## Requirements

These instructions are for a fresh **Windows 10/11** PC. Install:

- Git
- Node.js 20.19+ or 22.12+ (includes npm)
- Python 3.12 and the Python launcher (`py`)
- Go 1.20+

Verify the tools from PowerShell:

```powershell
git --version
node --version
npm --version
py --version
go version
```

The repository includes Sherlock and PhoneInfoga as Git submodules. Clone with `--recurse-submodules` so those source directories are populated:

```powershell
git clone --recurse-submodules https://github.com/HB936/Digital-Footprint-Finder.git
Set-Location .\Digital-Footprint-Finder
```

If you already cloned without submodules:

```powershell
git submodule update --init --recursive
```

## Install dependencies

### 1. Set up Python and Sherlock

Create the project virtual environment and install Sherlock plus the Flask packages used by the optional Python service:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e .\sherlock flask flask-cors
```

If PowerShell blocks environment activation, allow it for the current terminal and activate again:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Keep the `.venv` folder in the project root. The local backend invokes Sherlock using `.venv\Scripts\python.exe`.

### 2. Install Node.js packages

From the project root, install the root, frontend, backend, and API packages:

```powershell
npm run install-all
```

### 3. Install Puppeteer's Chrome browser

Puppeteer is an npm dependency, but its Chrome browser must also be present for local image search:

```powershell
Push-Location .\backend
npx puppeteer browsers install chrome
Pop-Location
```

### 4. Build the PhoneInfoga executable

The PhoneInfoga source is included as a submodule, but its Windows executable is generated locally and is not included in a fresh clone:

```powershell
Set-Location .\phoneinfoga
go mod download
New-Item -ItemType Directory -Force .\bin | Out-Null
go build -o .\bin\phoneinfoga.exe .
Set-Location ..
```

The backend expects the resulting file at `phoneinfoga\bin\phoneinfoga.exe`.

## Run locally

Ensure the `.venv` is activated, then from the repository root run:

```powershell
npm run dev
```

The app starts the frontend, Node.js backend, and Python service. Open **http://localhost:5173**. The frontend forwards `/api` requests to the backend on port `3000`.

Stop the development processes with **Ctrl+C**.

### Run services separately

If you prefer separate terminals:

**Terminal 1 — backend**

```powershell
Set-Location .\backend
npm run dev
```

**Terminal 2 — frontend**

```powershell
Set-Location .\frontend
npm run dev
```

Activate the root `.venv` before starting the services if you also want the Python Flask service.

## Configuration

No API keys are required for the default email, username, or image flows. PhoneInfoga can skip scanners that require their own API keys; its general number details and search links may still be available.

The backend listens on port `3000` by default. To change it for a local session:

```powershell
$env:PORT = "3001"
```

If you change the backend port, update the `/api` proxy target in `frontend\vite.config.js` to match.

## Build and lint

Build the frontend for production:

```powershell
npm run build
```

Lint the frontend:

```powershell
npm run lint --prefix frontend
```

## Deploy to Vercel

The repository includes `vercel.json` for the static frontend and Vercel API function. Import the GitHub repository into Vercel and deploy using the checked-in configuration.

The local Node backend depends on Sherlock, PhoneInfoga, and a Puppeteer browser. Those local-runtime searches are not available through the Vercel API; email search is the supported serverless search.

## Troubleshooting

- **`http proxy error` or `ECONNREFUSED`:** make sure the Node backend is running on port `3000`; restart `npm run dev`.
- **`No Python at ...` when searching usernames:** the `.venv` may refer to a Python installation that has moved. Repair it in place and reinstall Sherlock's packages:

  ```powershell
  python -m venv --upgrade .venv
  .\.venv\Scripts\python.exe -m pip install --force-reinstall -e .\sherlock flask flask-cors
  ```

- **Puppeteer reports `Could not find Chrome`:** run the Chrome installation command from [Install dependencies](#3-install-puppeteers-chrome-browser).
- **Phone search says PhoneInfoga is unavailable:** build `phoneinfoga\bin\phoneinfoga.exe` using the Go instructions above.
- **Port `3000` is already in use:** stop the other process or set a different `PORT` and update the Vite proxy target.
