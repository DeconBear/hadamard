import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

export class ScreenshotCancelledError extends Error {
  constructor(message = 'Desktop screenshot was cancelled.') {
    super(message);
    this.name = 'ScreenshotCancelledError';
  }
}

function run(command: string, args: string[], timeoutMs = 30_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { windowsHide: true, timeout: timeoutMs }, (error) => {
      if (error) reject(error);
      else resolve();
    });
    child.on('error', reject);
  });
}

async function ensureParent(filePath: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
}

function windowsScreenshotScript(outputPath: string): string {
  const escaped = outputPath.replace(/'/g, "''");
  return [
    'Add-Type -AssemblyName System.Windows.Forms;',
    'Add-Type -AssemblyName System.Drawing;',
    '$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen;',
    '$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height;',
    '$g = [System.Drawing.Graphics]::FromImage($bmp);',
    '$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size);',
    `$bmp.Save('${escaped}', [System.Drawing.Imaging.ImageFormat]::Png);`,
    '$g.Dispose(); $bmp.Dispose();',
  ].join(' ');
}

function windowsRegionScript(outputPath: string): string {
  const escaped = outputPath.replace(/'/g, "''");
  return [
    'Add-Type -AssemblyName System.Windows.Forms;',
    'Add-Type -AssemblyName System.Drawing;',
    '$form = New-Object System.Windows.Forms.Form;',
    '$form.FormBorderStyle = "None"; $form.Opacity = 0.25; $form.BackColor = "Black";',
    '$form.StartPosition = "Manual"; $form.Bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen;',
    '$form.TopMost = $true; $form.KeyPreview = $true;',
    '$start = $null; $end = $null; $cancelled = $false;',
    '$paint = { param($s, $e) if ($null -ne $start -and $null -ne $end) { $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Cyan, 2); $s.Graphics.DrawRectangle($pen, [Math]::Min($start.X, $end.X) - $s.Left, [Math]::Min($start.Y, $end.Y) - $s.Top, [Math]::Abs($end.X - $start.X), [Math]::Abs($end.Y - $start.Y)); $pen.Dispose() } };',
    '$form.Add_Paint($paint);',
    '$form.Add_KeyDown({ if ($_.KeyCode -eq "Escape") { $script:cancelled = $true; $form.Close() } });',
    '$form.Add_MouseDown({ $script:start = [System.Windows.Forms.Cursor]::Position });',
    '$form.Add_MouseMove({ if ($null -ne $script:start) { $script:end = [System.Windows.Forms.Cursor]::Position; $form.Invalidate() } });',
    '$form.Add_MouseUp({ $script:end = [System.Windows.Forms.Cursor]::Position; $form.Close() });',
    '[void]$form.ShowDialog();',
    'if ($script:cancelled -or $null -eq $start -or $null -eq $end) { exit 2 }',
    '$x = [Math]::Min($start.X, $end.X); $y = [Math]::Min($start.Y, $end.Y);',
    '$w = [Math]::Abs($end.X - $start.X); $h = [Math]::Abs($end.Y - $start.Y);',
    'if ($w -lt 2 -or $h -lt 2) { exit 2 }',
    '$bmp = New-Object System.Drawing.Bitmap $w, $h;',
    '$g = [System.Drawing.Graphics]::FromImage($bmp);',
    '$g.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)));',
    `$bmp.Save('${escaped}', [System.Drawing.Imaging.ImageFormat]::Png);`,
    '$g.Dispose(); $bmp.Dispose();',
  ].join(' ');
}

export async function captureDesktopScreenshot(outputPath: string): Promise<void> {
  const absolute = path.resolve(outputPath);
  await ensureParent(absolute);
  if (process.platform === 'win32') {
    await run('powershell.exe', ['-NoProfile', '-Command', windowsScreenshotScript(absolute)]);
    return;
  }
  if (process.platform === 'darwin') {
    await run('screencapture', ['-x', absolute]);
    return;
  }
  await run('gnome-screenshot', ['-f', absolute]);
}

export async function captureDesktopRegionScreenshot(outputPath: string): Promise<void> {
  const absolute = path.resolve(outputPath);
  await ensureParent(absolute);
  if (process.platform === 'win32') {
    try {
      await run('powershell.exe', ['-NoProfile', '-Command', windowsRegionScript(absolute)], 120_000);
    } catch (error) {
      const exitCode = (error as { code?: number | string }).code;
      if (exitCode === 2) throw new ScreenshotCancelledError();
      throw error;
    }
    return;
  }
  if (process.platform === 'darwin') {
    await run('screencapture', ['-i', '-x', absolute], 120_000);
    return;
  }
  await run('gnome-screenshot', ['-a', '-f', absolute], 120_000);
}
