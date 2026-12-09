# Run from the project root:  powershell -File branding\install_icons.ps1
$res = "android\app\src\main\res"
foreach ($d in "mdpi","hdpi","xhdpi","xxhdpi","xxxhdpi") {
  $target = "$res\mipmap-$d"
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Get-ChildItem "$target\ic_launcher*" -ErrorAction SilentlyContinue | Remove-Item -Force
  Copy-Item "branding\mipmap-$d\*.png" $target
}
# Adaptive-icon definitions (if the project has any) would hide the new icon on Android 8+
Get-ChildItem "$res\mipmap-anydpi-v26\ic_launcher*.xml" -ErrorAction SilentlyContinue | Remove-Item -Force
Write-Host "Icons installed. Rebuild the app to see them."
