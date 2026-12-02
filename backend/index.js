const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const axios = require("axios");
const multer = require("multer");
const path = require("path");
const { spawn, execFile } = require("child_process");
const puppeteer = require("puppeteer");
const fsSync = require("fs");
const fs = require("fs").promises;
const os = require("os");
const { translate } = require("google-translate-api-x");


// Load environment variables
dotenv.config();

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

// Middleware
app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

/* -------------------- EMAIL CHECK -------------------- */
app.post("/api/email", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required" });

    let response;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        response = await axios.get(
          "https://api.xposedornot.com/v1/breach-analytics",
          {
            params: { email },
            headers: {
              Accept: "application/json",
              "User-Agent": "DigitalFootprintFinder/1.0",
            },
            timeout: 15000,
            validateStatus: () => true,
          }
        );
        break;
      } catch (error) {
        if (error.code !== "ECONNRESET" || attempt === 2) throw error;
      }
    }

    if (response.status < 200 || response.status >= 300) {
      return res.status(response.status).json({
        error: response.data?.message || "Email breach service rejected the request",
      });
    }

    res.json(response.data);
  } catch (apiError) {
    console.error("Email API Error:", apiError.message);
    res.status(500).json({
      error: "Failed to check email",
      details: apiError.code === "ECONNRESET"
        ? "The external breach service reset the connection. Please try again."
        : apiError.message,
    });
  }
});

/* -------------------- USERNAME CHECK -------------------- */
app.post("/api/username", async (req, res) => {
  try {
    const { username } = req.body;
    if (!username) {
      return res.status(400).json({ error: "Username is required" });
    }

    const sherlockPath = path.resolve(__dirname, '..', 'sherlock', 'sherlock_project', 'sherlock.py');
    const pythonExecutable = process.env.VERCEL ? 'python3' : path.resolve(__dirname, '..', '.venv', 'Scripts', 'python.exe');
    const sherlock = spawn(pythonExecutable, [
      sherlockPath,
      "--timeout", "10",
      "--print-found",
      username
    ]);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    sherlock.stdout.on('data', (data) => {
      const lines = data.toString().split('\n');
      for (const line of lines) {
        if (line.startsWith('[+]')) {
          const parts = line.split(': ');
          if (parts.length > 1) {
            const platform = parts[0].replace('[+] ', '').trim();
            const url = parts.slice(1).join(': ').trim();
            const result = {
              platform,
              exists: true,
              url,
            };
            res.write(`data: ${JSON.stringify(result)}\n\n`);
          }
        }
      }
    });

    sherlock.stderr.on('data', (data) => {
      console.error(`Sherlock stderr: ${data}`);
    });

    let processErrorSent = false;
    sherlock.on('error', (error) => {
      processErrorSent = true;
      console.error(`Sherlock spawn error: ${error.message}`);
      res.write(`data: ${JSON.stringify({ error: `Failed to start Sherlock: ${error.message}` })}\n\n`);
      res.end();
    });

    sherlock.on('close', (code) => {
      console.log(`Sherlock process exited with code ${code}`);
      if (code !== 0 && !processErrorSent) {
        res.write(`data: ${JSON.stringify({ error: `Sherlock exited with code ${code}. Check the backend logs for details.` })}\n\n`);
      }
      res.end();
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* -------------------- PHONE CHECK -------------------- */
app.post("/api/phone", async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: "Phone number is required" });

    const normalizedPhone = String(phone).replace(/[\s()-]/g, "");
    if (!/^\+[1-9]\d{1,14}$/.test(normalizedPhone)) {
      return res.status(400).json({ error: "Enter a valid international phone number." });
    }

    const phoneinfogaPath = path.resolve(
      __dirname,
      "..",
      "phoneinfoga",
      "bin",
      process.platform === "win32" ? "phoneinfoga.exe" : "phoneinfoga"
    );
    if (!fsSync.existsSync(phoneinfogaPath)) {
      return res.status(501).json({
        error: `PhoneInfoga is not available for ${process.platform} in this project.`,
      });
    }

    execFile(phoneinfogaPath, ["scan", "-n", normalizedPhone], {
      timeout: 60000,
      maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        console.error(`PhoneInfoga execution error: ${stderr || error.message}`);
        return res.status(500).json({
          error: "Failed to run phone number scan.",
          details: stderr || error.message,
        });
      }

      const output = stdout.toString();
      const results = {};

      const localInfoRegex =
        /Raw local:\s*(.*?)\s*Local:\s*(.*?)\s*E164:\s*(.*?)\s*International:\s*(.*?)\s*Country:\s*(.*?)\s*2 scanner/s;
      const localMatch = output.match(localInfoRegex);

      if (localMatch) {
        results.raw_local = localMatch[1].trim();
        results.local = localMatch[2].trim();
        results.e164 = localMatch[3].trim();
        results.international = localMatch[4].trim();
        results.country = localMatch[5].trim();
      }

      const generalSearchRegex = /General:[\s\S]*?URL:\s*(https[^\s]*)/;
      const generalMatch = output.match(generalSearchRegex);
      if (generalMatch) results.google_search_url = generalMatch[1].trim();

      console.log("Parsed results:", results);
      if (Object.keys(results).length === 0)
        return res
          .status(404)
          .json({ error: "No structured information found.", details: output });

      res.json(results);
    });
  } catch (error) {
    console.error("Server Error:", error);
    res.status(500).json({
      error: "Internal server error.",
      details: error.message,
    });
  }
});

/* -------------------- IMAGE REVERSE SEARCH -------------------- */
app.post("/api/image", upload.single("image"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Image file is required" });

  const tmpPath = path.join(os.tmpdir(), `upload-${Date.now()}.jpg`);
  await fs.writeFile(tmpPath, req.file.buffer);

  let browser;
  try {
    console.log("Launching browser for Yandex reverse search...");

    browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--window-size=1280,800',
      ],
      dumpio: true, // Pipe browser process stdout/stderr to process
    });

    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36');
    page.setDefaultTimeout(120000); // 120 seconds

    // ✅ Use yandex.com (not /images/search)
    await page.goto("https://yandex.com", { waitUntil: "domcontentloaded" });
    console.log("Page loaded");

    // Accept cookies if prompted
    try {
      await page.evaluate(() => {
        const btn = document.querySelector('button[role="button"], button');
        if (btn && /accept|agree/i.test(btn.innerText)) btn.click();
      });
    } catch (_) { }

    // ✅ Upload via Yandex camera input
    await page.waitForSelector("input#image-search", { visible: true, timeout: 20000 });
    const fileInput = await page.$("input#image-search");
    await fileInput.uploadFile(tmpPath);
    console.log("Image uploaded...");

    // Wait for redirect and results
    await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 60000 });
    await new Promise((resolve) => setTimeout(resolve, 3000));
    console.log("Results page loaded - Search tab");

    // ✅ STEP 1: Extract data from the Search tab FIRST
    console.log("Extracting data from Search tab...");
    const searchTabData = await page.evaluate(() => {
      const getText = (sel) => document.querySelector(sel)?.innerText || "";
      const title = getText("h1") || getText(".CbirObjectResponse-Title") || getText("title");
      const description = getText(".CbirObjectResponse-Text") || getText(".CbirObjectResponse") || getText(".cbir-block") || "";

      const sites = Array.from(document.querySelectorAll("a"))
        .map((a) => a.href)
        .filter((href) => href.startsWith("http"))
        .slice(0, 15);

      return { title, description, sites };
    });
    console.log("Search tab data extracted:", { title: searchTabData.title, siteCount: searchTabData.sites.length });

    // ✅ STEP 2: Now click on "Similar images" tab
    try {
      console.log("Looking for Similar images tab...");
      
      // Wait for the tab to be available
      await page.waitForSelector('a[data-cbir-page-type="similar"]', { timeout: 10000 });
      
      // Click the Similar images tab
      await page.click('a[data-cbir-page-type="similar"]');
      console.log("Clicked Similar images tab");
      
      // Wait for navigation to similar images page
      await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
      
      // Additional wait for images to fully load
      await new Promise((resolve) => setTimeout(resolve, 4000));
      console.log("Similar images tab loaded");
      
      // Log current URL to verify
      const currentUrl = page.url();
      console.log("Current page URL:", currentUrl);
      
    } catch (err) {
      console.log("Error clicking similar images tab:", err.message);
    }

    // ✅ STEP 3: Extract similar images from the Similar images tab
    console.log("Extracting similar images...");
    const similarImagesData = await page.evaluate(() => {
      const seenUrls = new Set();
      
      // Target the specific Yandex image class
      const imageElements = document.querySelectorAll("img.ImagesContentImage-Image");
      console.log("Found ImagesContentImage-Image elements:", imageElements.length);
      
      const similarImages = Array.from(imageElements)
        .map((img) => {
          // The src might be relative (//avatars.mds.yandex.net/...)
          let src = img.src;
          
          // Convert protocol-relative URLs to https
          if (src && src.startsWith("//")) {
            src = "https:" + src;
          }
          
          return src;
        })
        .filter((src) => {
          if (!src) return false;
          if (!src.startsWith("http")) return false;
          if (src.includes("data:image")) return false;
          
          // Check if we've seen this exact URL
          if (seenUrls.has(src)) return false;
          
          seenUrls.add(src);
          return true;
        })
        .slice(0, 50); // Get up to 50 unique images

      return similarImages;
    });
    console.log("Similar images extracted:", similarImagesData.length);

    // ✅ STEP 4: Combine data from both tabs
    const results = {
      title: searchTabData.title,
      description: searchTabData.description,
      sites: searchTabData.sites,
      similarImages: similarImagesData
    };

    // Use translate package (CommonJS compatible)
    try {
      if (results.title) {
        if (results.title.toLowerCase().includes('yandex uses cookies')) {
          results.title = 'Image Search Results';
        }
        const titleRes = await translate(results.title, { to: "en", client: "gtx" });
        results.title = titleRes.text;
        
        // If title is the default Yandex title, replace it
        if (results.title === "Yandex Images: search for images") {
          results.title = "Similar Images";
        }
      }

      if (results.description) {
        const descRes = await translate(results.description, { to: "en", client: "gtx" });
        results.description = descRes.text;
      }
    } catch (translateError) {
      console.error("Translation Error:", translateError.message);
      // Non-fatal: continue with original title/description
    }

    await browser.close();
    await fs.unlink(tmpPath);

    res.json({ success: true, data: results });
  } catch (err) {
    console.error("Reverse image search error:", err);
    if (browser) await browser.close().catch(() => { });
    await fs.unlink(tmpPath).catch(() => { });
    res.status(500).json({
      error: "Reverse image search failed",
      details: err.message,
      stack: err.stack, // Add stack for more detailed debugging
    });
  }
});

/* -------------------- START SERVER -------------------- */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
