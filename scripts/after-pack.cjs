const fs = require('node:fs');
const path = require('node:path');

/**
 * Stamps the custom PromptShield icon and version metadata directly onto
 * win-unpacked/PromptShield.exe via `rcedit` without requiring winCodeSign.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') {
    return;
  }

  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const iconPath = path.resolve(context.packager.projectDir, 'build', 'icon.ico');
  const version = context.packager.appInfo.version || '1.0.0';

  if (!fs.existsSync(exePath)) {
    console.warn(`[afterPack] Executable not found at ${exePath}; skipping rcedit.`);
    return;
  }
  if (!fs.existsSync(iconPath)) {
    console.warn(`[afterPack] Icon not found at ${iconPath}; skipping rcedit.`);
    return;
  }

  try {
    const { rcedit } = await import('rcedit');
    await rcedit(exePath, {
      icon: iconPath,
      'file-version': version,
      'product-version': version,
      'version-string': {
        ProductName: 'PromptShield',
        FileDescription:
          'Zero-trust offline local PII & secret firewall for AI prompts and files',
        CompanyName: 'Aman Pati',
        OriginalFilename: exeName,
        InternalFilename: 'PromptShield',
      },
    });
    console.log(`[afterPack] Stamped icon and PE metadata onto ${exeName}`);
  } catch (err) {
    console.warn(
      `[afterPack] rcedit failed gracefully (continuing build): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
};
