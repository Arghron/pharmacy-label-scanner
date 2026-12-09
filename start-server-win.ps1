param(
  [int]$Port = 8080
)

$Root = $PSScriptRoot
$Prefix = "http://localhost:$Port/"

$MimeTypes = @{
  ".html"        = "text/html; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".js"          = "application/javascript; charset=utf-8"
  ".mjs"         = "application/javascript; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".wasm"        = "application/wasm"
  ".gz"          = "application/octet-stream"
  ".png"         = "image/png"
  ".jpg"         = "image/jpeg"
  ".svg"         = "image/svg+xml"
  ".ico"         = "image/x-icon"
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "================================================================"
Write-Host "  Pharmacy 2D Label Scanner (Zero-Python Windows HTTP Server)"
Write-Host "================================================================"
Write-Host "  Open: http://localhost:$Port/index.html"
Write-Host "  Press Ctrl+C or close this window to stop."
Write-Host "================================================================"

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $Req = $Context.Request
    $Res = $Context.Response

    $RelPath = $Req.Url.AbsolutePath.TrimStart("/")
    if ([string]::IsNullOrWhiteSpace($RelPath)) { $RelPath = "index.html" }

    # Prevent path traversal outside app folder
    $SafeRel = $RelPath -replace "/", "\"
    $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRel))

    if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
      $Res.StatusCode = 404
      $NotFoundBytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
      $Res.OutputStream.Write($NotFoundBytes, 0, $NotFoundBytes.Length)
      $Res.Close()
      continue
    }

    $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
    $Res.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
    $Res.AddHeader("Cache-Control", "no-cache")
    $Res.AddHeader("Cross-Origin-Opener-Policy", "same-origin")

    $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
    $Res.ContentLength64 = $Bytes.Length
    $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Res.Close()
  }
}
finally {
  if ($Listener.IsListening) { $Listener.Stop() }
  $Listener.Close()
}
