# Export the deck to PDF and per-slide PNG previews using PowerPoint (COM).
# Usage: powershell -ExecutionPolicy Bypass -File export_pdf.ps1 [-Name CODERED26_SwiftGrid_Round1]
param([string]$Name = "CODERED26_SwiftGrid_Round1")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$pptx = Join-Path $root "$Name.pptx"
$pdf = Join-Path $root "$Name.pdf"
$prev = Join-Path $PSScriptRoot "preview"
New-Item -ItemType Directory -Force $prev | Out-Null

$app = New-Object -ComObject PowerPoint.Application
try {
    # Open(FileName, ReadOnly, Untitled, WithWindow)
    $pres = $app.Presentations.Open($pptx, -1, 0, 0)
    $pres.SaveAs($pdf, 32)
    $i = 1
    foreach ($s in $pres.Slides) {
        $s.Export((Join-Path $prev ("slide{0}.png" -f $i)), "PNG", 1920, 1080)
        $i++
    }
    $pres.Close()
} finally {
    # never close PowerPoint if the user has other decks open
    if ($app.Presentations.Count -eq 0) { $app.Quit() }
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
}
Write-Output "PDF: $pdf"
Write-Output "Previews: $prev"
