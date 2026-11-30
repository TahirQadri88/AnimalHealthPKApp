@echo off
rem Khyber Print Bridge - setup. Double-click to install or update.
rem It copies a small helper to your user folder, starts it, and makes it start with Windows.
rem The helper passes receipts from the Khyber Traders app straight to the thermal printer.
rem It listens only on this computer (127.0.0.1) and only answers the app.
setlocal
set "KT_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $dir = Join-Path $env:LOCALAPPDATA 'KhyberPrintBridge'; New-Item -ItemType Directory -Force -Path $dir | Out-Null; $ps1 = Join-Path $dir 'KhyberPrintBridge.ps1'; $pidFile = Join-Path $dir 'bridge.pid'; if (Test-Path $pidFile) { try { $old = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue; if ($old -and $old.ProcessName -like 'powershell*') { Stop-Process -Id $old.Id -Force -ErrorAction SilentlyContinue } } catch {} }; $t = [IO.File]::ReadAllText($env:KT_SELF); $i = $t.LastIndexOf('#PS' + '-BEGIN'); [IO.File]::WriteAllText($ps1, $t.Substring($i), (New-Object Text.UTF8Encoding($true))); $args2 = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"' + $ps1 + '\"'; $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Khyber Print Bridge.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath = 'powershell.exe'; $s.Arguments = $args2; $s.WindowStyle = 7; $s.Description = 'Khyber Print Bridge'; $s.Save(); Start-Process powershell.exe -WindowStyle Hidden -ArgumentList $args2; Write-Host 'Starting the helper...'; $r = $null; for ($n = 0; $n -lt 10 -and -not $r; $n++) { Start-Sleep -Seconds 2; try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:17777/status' -TimeoutSec 5 } catch {} }; Write-Host ''; if ($r) { Write-Host 'Installed and running.' -ForegroundColor Green; Write-Host $r.Content } else { Write-Host 'Installed, but the helper did not answer. See bridge.log in:' -ForegroundColor Yellow; Write-Host $dir }"
echo.
echo You can close this window. Now open the app: Admin - Settings - Sharp thermal printing.
pause
exit /b
#PS-BEGIN
# Khyber Print Bridge. Passes receipt bytes from the Khyber Traders app to a Windows printer in RAW mode,
# so the printer draws the receipt with its own letters. Listens on 127.0.0.1 only.
$ErrorActionPreference = 'Stop'
$Version = '1.0'
$Port = 17777
$MaxBody = 4MB
# Only pages from these addresses may print. Anything else is refused.
$Allowed = @('https://tahirqadri88.github.io', 'http://localhost:5174', 'http://localhost:5173', 'http://127.0.0.1:5174')
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogFile = Join-Path $Dir 'bridge.log'
function Write-Log([string]$m) { try { Add-Content -LiteralPath $LogFile -Value ((Get-Date).ToString('s') + ' ' + $m) } catch {} }
try { Set-Content -LiteralPath (Join-Path $Dir 'bridge.pid') -Value $PID } catch {}
try { if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 1MB)) { Remove-Item $LogFile -Force } } catch {}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class KtRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFOW {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr handle);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr handle, int level, [In] DOCINFOW info);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr handle, byte[] bytes, int count, out int written);
  // Returns "" when every byte reached the spooler, otherwise what went wrong.
  public static string Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "Cannot open the printer (Windows error " + Marshal.GetLastWin32Error() + ")";
    try {
      DOCINFOW di = new DOCINFOW(); di.pDocName = "Khyber receipt"; di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) return "Cannot start the print job (Windows error " + Marshal.GetLastWin32Error() + ")";
      try {
        if (!StartPagePrinter(h)) return "Cannot start the page (Windows error " + Marshal.GetLastWin32Error() + ")";
        int written; bool ok = WritePrinter(h, data, data.Length, out written);
        int err = Marshal.GetLastWin32Error();
        EndPagePrinter(h);
        if (!ok || written != data.Length) return "Only " + written + " of " + data.Length + " bytes were sent (Windows error " + err + ")";
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
    return "";
  }
}
"@

function Get-PrinterList {
  $list = @()
  try { $list = @(Get-CimInstance -ClassName Win32_Printer | ForEach-Object { @{ name = $_.Name; isDefault = [bool]$_.Default } }) }
  catch { try { $list = @(Get-WmiObject -Class Win32_Printer | ForEach-Object { @{ name = $_.Name; isDefault = [bool]$_.Default } }) } catch {} }
  return ,$list
}

function Send-Response($stream, [int]$code, [string]$reason, [string]$origin, [string]$json) {
  $body = [Text.Encoding]::UTF8.GetBytes($json)
  $h = "HTTP/1.1 $code $reason`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($body.Length)`r`nConnection: close`r`nCache-Control: no-store`r`n"
  if ($origin) {
    $h += "Access-Control-Allow-Origin: $origin`r`nVary: Origin`r`nAccess-Control-Allow-Methods: GET, POST, OPTIONS`r`nAccess-Control-Allow-Headers: Content-Type`r`nAccess-Control-Allow-Private-Network: true`r`nAccess-Control-Max-Age: 600`r`n"
  }
  $head = [Text.Encoding]::ASCII.GetBytes($h + "`r`n")
  $stream.Write($head, 0, $head.Length)
  if ($body.Length -gt 0) { $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}

function Invoke-Client($client) {
  # Short, so a connection the browser opens and never uses cannot hold up the next receipt.
  $client.ReceiveTimeout = 3000; $client.SendTimeout = 5000
  $stream = $client.GetStream()
  $buf = New-Object byte[] 65536
  $ms = New-Object IO.MemoryStream
  $headEnd = -1
  # Read until the blank line that ends the headers.
  while ($headEnd -lt 0) {
    $n = $stream.Read($buf, 0, $buf.Length)
    if ($n -le 0) { return }
    $ms.Write($buf, 0, $n)
    if ($ms.Length -gt 65536 + $MaxBody) { return }
    $all = $ms.ToArray()
    for ($i = 3; $i -lt $all.Length; $i++) {
      if ($all[$i] -eq 10 -and $all[$i-1] -eq 13 -and $all[$i-2] -eq 10 -and $all[$i-3] -eq 13) { $headEnd = $i + 1; break }
    }
  }
  $all = $ms.ToArray()
  $headText = [Text.Encoding]::ASCII.GetString($all, 0, $headEnd)
  $lines = $headText -split "`r`n"
  $parts = $lines[0] -split ' '
  if ($parts.Length -lt 2) { return }
  $method = $parts[0]; $target = $parts[1]
  $headers = @{}
  foreach ($l in $lines[1..($lines.Length - 1)]) { $k = $l.IndexOf(':'); if ($k -gt 0) { $headers[$l.Substring(0, $k).Trim().ToLower()] = $l.Substring($k + 1).Trim() } }
  $origin = ''
  if ($headers.ContainsKey('origin')) { $origin = $headers['origin'] }
  $okOrigin = ''
  if ($origin -and ($Allowed -contains $origin)) { $okOrigin = $origin }
  $path = $target; $query = ''
  $q = $target.IndexOf('?'); if ($q -ge 0) { $path = $target.Substring(0, $q); $query = $target.Substring($q + 1) }

  if ($origin -and -not $okOrigin) { Send-Response $stream 403 'Forbidden' '' '{"ok":false,"error":"This page is not allowed to print."}'; Write-Log "refused origin $origin"; return }
  if ($method -eq 'OPTIONS') { Send-Response $stream 204 'No Content' $okOrigin ''; return }

  if ($method -eq 'GET' -and $path -eq '/status') {
    $printers = Get-PrinterList
    Send-Response $stream 200 'OK' $okOrigin (@{ ok = $true; name = 'Khyber Print Bridge'; version = $Version; printers = $printers } | ConvertTo-Json -Compress -Depth 4)
    return
  }

  if ($method -eq 'POST' -and $path -eq '/print') {
    # Printing needs a known page; a request with no Origin (typed into a browser, another program) is refused.
    if (-not $okOrigin) { Send-Response $stream 403 'Forbidden' '' '{"ok":false,"error":"Printing is only accepted from the app."}'; return }
    $len = 0
    if ($headers.ContainsKey('content-length')) { $len = [int]$headers['content-length'] }
    if ($len -le 0 -or $len -gt $MaxBody) { Send-Response $stream 413 'Too Large' $okOrigin '{"ok":false,"error":"Nothing to print, or the job is too large."}'; return }
    $body = New-Object byte[] $len
    $have = $all.Length - $headEnd
    if ($have -gt $len) { $have = $len }
    if ($have -gt 0) { [Array]::Copy($all, $headEnd, $body, 0, $have) }
    while ($have -lt $len) {
      $n = $stream.Read($body, $have, $len - $have)
      if ($n -le 0) { Send-Response $stream 400 'Bad Request' $okOrigin '{"ok":false,"error":"The job arrived incomplete."}'; return }
      $have += $n
    }
    $printer = ''
    foreach ($pair in ($query -split '&')) { $kv = $pair -split '=', 2; if ($kv.Length -eq 2 -and $kv[0] -eq 'printer') { $printer = [Uri]::UnescapeDataString($kv[1].Replace('+', ' ')) } }
    $known = @(Get-PrinterList | ForEach-Object { $_.name })
    if (-not $printer -or -not ($known -contains $printer)) { Send-Response $stream 404 'Not Found' $okOrigin '{"ok":false,"error":"That printer is not installed on this computer."}'; return }
    $err = [KtRawPrinter]::Send($printer, $body)
    if ($err) { Write-Log "print failed on '$printer': $err"; Send-Response $stream 500 'Error' $okOrigin (@{ ok = $false; error = $err } | ConvertTo-Json -Compress); return }
    Write-Log "printed $len bytes on '$printer'"
    Send-Response $stream 200 'OK' $okOrigin (@{ ok = $true; bytes = $len } | ConvertTo-Json -Compress)
    return
  }
  Send-Response $stream 404 'Not Found' $okOrigin '{"ok":false,"error":"Unknown request."}'
}

try {
  $listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, $Port)
  $listener.Start()
} catch { Write-Log "could not listen on port ${Port}: $($_.Exception.Message) (is it already running?)"; exit 1 }
Write-Log "Khyber Print Bridge $Version listening on 127.0.0.1:$Port"
while ($true) {
  $client = $null
  try { $client = $listener.AcceptTcpClient(); Invoke-Client $client }
  catch { Write-Log "request failed: $($_.Exception.Message)" }
  finally { if ($client) { try { $client.Close() } catch {} } }
}
