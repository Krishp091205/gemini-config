# Master Framework Diagnostic Script
# Collects hardware and system metrics for Master Agent telemetry

Write-Host "=========================================="
Write-Host "MASTER FRAMEWORK - SYSTEM DIAGNOSTIC SCAN"
Write-Host "=========================================="

# 1. Disk & Storage Stats
Write-Host "`n[1/5] Storage Diagnostics..."
Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID, @{Name="FreeGB";Expression={[math]::Round($_.FreeSpace/1GB,2)}}, @{Name="TotalGB";Expression={[math]::Round($_.Size/1GB,2)}} | Format-Table -AutoSize

# 2. Operating System & Memory
Write-Host "`n[2/5] OS & Memory Diagnostics..."
$os = Get-CimInstance Win32_OperatingSystem
$totalRAM = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)
$freeRAM = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
$usedRAM = [math]::Round($totalRAM - $freeRAM, 2)
$ramPercent = [math]::Round(($usedRAM / $totalRAM) * 100, 1)

Write-Host "Total RAM: $totalRAM GB"
Write-Host "Free RAM:  $freeRAM GB ($ramPercent% used)"
Write-Host "OS Name:   $($os.Caption)"

# 3. CPU & GPU Details
Write-Host "`n[3/5] Processor & Graphics Diagnostics..."
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
Write-Host "CPU: $($cpu.Name) ($($cpu.NumberOfCores) Cores, $($cpu.NumberOfLogicalProcessors) Threads)"
$gpu = Get-CimInstance Win32_VideoController | Select-Object -First 1
Write-Host "GPU: $($gpu.Name) (Driver: $($gpu.DriverVersion))"

# 4. Network Latency & Connectivity
Write-Host "`n[4/5] Network Latency Check..."
$ping = Test-Connection -ComputerName "1.1.1.1" -Count 3 -ErrorAction SilentlyContinue
if ($ping) {
    $avgPing = ($ping | Measure-Object -Property ResponseTime -Average).Average
    Write-Host "Ping to 1.1.1.1 (Cloudflare DNS): $([math]::Round($avgPing, 1)) ms"
} else {
    Write-Host "Ping test unavailable."
}

# 5. Active Process Count & Top Memory Consumers
Write-Host "`n[5/5] Background Process Audit..."
$processes = Get-Process
Write-Host "Total Running Processes: $($processes.Count)"
Write-Host "Top 5 Memory Consumers:"
$processes | Sort-Object WorkingSet64 -Descending | Select-Object -First 5 Name, @{Name="MemoryMB";Expression={[math]::Round($_.WorkingSet64/1MB,1)}} | Format-Table -AutoSize

Write-Host "Diagnostic scan completed successfully."
