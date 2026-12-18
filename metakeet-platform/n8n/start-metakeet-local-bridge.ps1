# METAKEET AI Local Bridge (Ollama + Self-Hosted n8n + Auto-Restarting Cloudflare Tunnels)
# Run this script in PowerShell on Windows 11 whenever your laptop starts or tunnels disconnect.
$ErrorActionPreference = "Continue"

$Node22Dir = "$env:USERPROFILE\.n8n-runtime\node-v22.14.0-win-x64"
$N8nStartCmd = "$env:USERPROFILE\.n8n-app\start-n8n.cmd"
$Cloudflared = "$env:USERPROFILE\.n8n-runtime\cloudflared.exe"
$LogDir = "$env:USERPROFILE\.n8n\bridge-logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# 1. Ensure Ollama is running
if (-not (Get-Process -Name "ollama" -ErrorAction SilentlyContinue)) {
  Start-Process -FilePath "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" -ArgumentList "serve" -WindowStyle Hidden
  Start-Sleep -Seconds 3
}

# 2. Ensure n8n is listening on 127.0.0.1:5678
try {
  Invoke-WebRequest -Uri "http://127.0.0.1:5678/healthz" -UseBasicParsing -TimeoutSec 2 | Out-Null
} catch {
  Start-Process -FilePath "cmd.exe" -ArgumentList "/c `"$N8nStartCmd`"" -WindowStyle Hidden
  Start-Sleep -Seconds 6
}

# 3. Auto-restarting supervisor loop for both free Cloudflare Quick Tunnels
Write-Host "Starting Cloudflare Tunnels for Ollama (11434) and n8n (5678)..."
Write-Host "Check $LogDir\ollama-tunnel.log and $LogDir\n8n-tunnel.log for active URLs."

$ollamaProc = $null
$n8nTunnelProc = $null

while ($true) {
  if (-not $ollamaProc -or $ollamaProc.HasExited) {
    $ollamaProc = Start-Process -FilePath $Cloudflared `
      -ArgumentList "tunnel --no-autoupdate --url http://127.0.0.1:11434 --http-host-header 127.0.0.1:11434" `
      -RedirectStandardError "$LogDir\ollama-tunnel.log" `
      -WindowStyle Hidden -PassThru
  }
  if (-not $n8nTunnelProc -or $n8nTunnelProc.HasExited) {
    $n8nTunnelProc = Start-Process -FilePath $Cloudflared `
      -ArgumentList "tunnel --no-autoupdate --url http://127.0.0.1:5678" `
      -RedirectStandardError "$LogDir\n8n-tunnel.log" `
      -WindowStyle Hidden -PassThru
  }
  Start-Sleep -Seconds 10
}
