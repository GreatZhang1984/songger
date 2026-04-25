# Songger - Visual Studio 2022 Build Tools 安装脚本
# 以管理员身份运行 PowerShell 后执行此脚本

$ErrorActionPreference = "Stop"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Songger: VS2022 Build Tools 安装脚本" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan

# 检查管理员权限
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Error "请以管理员身份运行 PowerShell！"
    exit 1
}

$InstallerPath = "$env:TEMP\vs_buildtools.exe"

# 步骤 1: 下载安装引导程序
Write-Host "`n[1/3] 正在下载 VS Build Tools 安装程序..." -ForegroundColor Yellow
if (-not (Test-Path $InstallerPath)) {
    try {
        Invoke-WebRequest -Uri "https://aka.ms/vs/17/release/vs_buildtools.exe" -OutFile $InstallerPath -UseBasicParsing
        Write-Host "下载完成: $InstallerPath" -ForegroundColor Green
    } catch {
        Write-Error "下载失败，请检查网络连接或手动下载: https://aka.ms/vs/17/release/vs_buildtools.exe"
        exit 1
    }
} else {
    Write-Host "安装程序已存在，跳过下载" -ForegroundColor Green
}

# 步骤 2: 执行静默安装
Write-Host "`n[2/3] 正在安装 C++ 构建工具（约需 10-20 分钟，请耐心等待）..." -ForegroundColor Yellow
Write-Host "安装的组件:" -ForegroundColor Gray
Write-Host "  - MSVC v143 C++ 编译器 (x64/x86)" -ForegroundColor Gray
Write-Host "  - Windows 11 SDK" -ForegroundColor Gray
Write-Host "  - CMake 工具" -ForegroundColor Gray
Write-Host "  - C++ 核心功能" -ForegroundColor Gray

& $InstallerPath `
    --quiet `
    --wait `
    --add Microsoft.VisualStudio.Workload.VCTools `
    --add Microsoft.VisualStudio.Component.Windows11SDK.22621 `
    --add Microsoft.VisualStudio.Component.CMake `
    --add Microsoft.VisualStudio.Component.VC.CMake.Project `
    --add Microsoft.VisualStudio.Component.TestTools.BuildTools `
    --includeRecommended

if ($LASTEXITCODE -ne 0) {
    Write-Error "安装失败，退出码: $LASTEXITCODE"
    exit 1
}

# 步骤 3: 验证
Write-Host "`n[3/3] 验证安装..." -ForegroundColor Yellow

$ClPath = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC"
$CMakePath = "${env:ProgramFiles}\CMake\bin\cmake.exe"

$HasVS = Test-Path $ClPath
$HasCMake = Test-Path $CMakePath

if ($HasVS) {
    Write-Host "OK MSVC 编译器已安装" -ForegroundColor Green
} else {
    Write-Warning "未找到 MSVC 编译器，可能需要重启终端或手动检查"
}

# 尝试运行 cl
$clResult = & cmd /c "cl.exe 2>&1" | Select-Object -First 1
if ($clResult -match "Microsoft.*C/C.*Compiler") {
    Write-Host "OK cl.exe 可正常运行" -ForegroundColor Green
} else {
    Write-Warning "cl.exe 不在 PATH 中，请使用 'Developer PowerShell for VS 2022'"
}

Write-Host "`n============================================" -ForegroundColor Cyan
Write-Host "  安装完成！" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "`n下一步:" -ForegroundColor White
Write-Host "  1. 打开 'Developer PowerShell for VS 2022'（开始菜单搜索）" -ForegroundColor Gray
Write-Host "  2. 进入 songger 项目目录" -ForegroundColor Gray
Write-Host "  3. 运行: cd electron/bridge; cmake -S . -B build -G 'Visual Studio 17 2022' -A x64" -ForegroundColor Gray
Write-Host "`n如果 cl.exe 验证失败，请重启计算机后再试。" -ForegroundColor Yellow
