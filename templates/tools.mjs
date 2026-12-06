// Template "tools": the landlord agent's Linux VM (Kajo's skill `linuxvm`,
// which lists this inventory; change both together). On top of the base
// template: uv with the base image's Python and the pinned packages of
// tools-requirements.txt (compiled from tools-requirements.in for Python 3.11),
// Bun, Typst, pandoc, and the PDF/OCR tools (poppler, qpdf, Ghostscript,
// Tesseract with German). The VMs have no internet: what is not here, the
// agent cannot install.
//
//   cd templates && npm install
//   E2B_API_URL=... E2B_API_KEY=... node tools.mjs
//
// Then: Sandbox.create('tools')
import { Template } from 'e2b'

const BUN_VERSION = '1.4.4'
const UV_VERSION = '0.13.1'
const TYPST_VERSION = '0.15.1'
const PANDOC_VERSION = '3.14'

export const tools = Template()
  .fromTemplate('base')
  .aptInstall(
    [
      'curl', 'ca-certificates', 'unzip', 'xz-utils', 'zip', 'sqlite3',
      'poppler-utils', 'qpdf', 'ghostscript',
      'tesseract-ocr', 'tesseract-ocr-deu', 'tesseract-ocr-eng',
      // ocrmypdf's optimizer.
      'pngquant', 'unpaper',
    ],
    { noInstallRecommends: true },
  )
  // uv into /usr/local/bin. It uses the base image's Python and never downloads one.
  .runCmd(
    `curl -LsSf https://astral.sh/uv/${UV_VERSION}/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh`,
    { user: 'root' },
  )
  // Bun, pinned.
  .runCmd(
    [
      `curl -fsSL https://bun.sh/install | env BUN_INSTALL=/usr/local bash -s "bun-v${BUN_VERSION}"`,
      'ln -sf /usr/local/bin/bun /usr/local/bin/bunx',
    ],
    { user: 'root' },
  )
  // Typst, static musl build from the GitHub release.
  .runCmd(
    [
      `curl -fsSL -o /tmp/typst.tar.xz https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-x86_64-unknown-linux-musl.tar.xz`,
      'tar -xJf /tmp/typst.tar.xz -C /tmp',
      'install -m 0755 /tmp/typst-x86_64-unknown-linux-musl/typst /usr/local/bin/typst',
      'rm -rf /tmp/typst.tar.xz /tmp/typst-x86_64-unknown-linux-musl',
    ],
    { user: 'root' },
  )
  // pandoc from its release: Debian's 2.17 has no Typst writer.
  .runCmd(
    [
      `curl -fsSL -o /tmp/pandoc.deb https://github.com/jgm/pandoc/releases/download/${PANDOC_VERSION}/pandoc-${PANDOC_VERSION}-1-amd64.deb`,
      'dpkg -i /tmp/pandoc.deb',
      'rm /tmp/pandoc.deb',
    ],
    { user: 'root' },
  )
  // Python packages into the system Python, as pinned.
  .copy('tools-requirements.txt', '/tmp/tools-requirements.txt')
  .runCmd(
    [
      'uv pip install --system --no-cache --python /usr/local/bin/python3 -r /tmp/tools-requirements.txt',
      'rm /tmp/tools-requirements.txt',
    ],
    { user: 'root' },
  )
  // Debian's ImageMagick policy forbids PDF (Ghostscript's history); the VM
  // is offline and holds only the chat's files, so images to PDF and back may.
  .runCmd(`sed -i '/pattern="PDF"/d;/pattern="PS"/d;/pattern="EPS"/d' /etc/ImageMagick-6/policy.xml`, { user: 'root' })
  // DuckDB loads its Excel reader on first use from the net, which the VMs
  // lack: install it for the sandbox user at build time.
  .runCmd(`python3 -c "import duckdb; duckdb.install_extension('excel')"`, { user: 'user' })
  .setEnvs({ UV_PYTHON_PREFERENCE: 'only-system', UV_PYTHON_DOWNLOADS: 'never', UV_LINK_MODE: 'copy' })
  .runCmd('uv --version && python --version && bun --version && typst --version && pandoc --version | head -1 && tesseract --version | head -1 && gs --version && pdftotext -v && qpdf --version | head -1 && python -c "import pandas, polars, duckdb, openpyxl, pypdf, pdfplumber, ocrmypdf, docx, markitdown, matplotlib"')

if (import.meta.url === `file://${process.argv[1]}`) {
  // No cpuCount/memoryMB: the server's defaults apply (all cores and
  // DEFAULT_MEMORY_MB); with MEMORY_MODE=regular a sandbox only takes the
  // memory it uses.
  const info = await Template.build(tools, 'tools', {
    onBuildLogs: (e) => console.log(String(e)),
  })
  console.log(`built tools: ${info.templateId}`)
}
