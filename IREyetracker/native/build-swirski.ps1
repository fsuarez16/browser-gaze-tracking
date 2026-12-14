param([string]$Emsdk='D:\emsdk',[string]$Ninja='')
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
if(!$Ninja){$Ninja=Join-Path $projectRoot 'tools\ninja\ninja.exe'}
if(!(Test-Path -LiteralPath $Ninja)){$Ninja=(Get-Command ninja -ErrorAction Stop).Source}
$sdkPython=Get-ChildItem -LiteralPath (Join-Path $Emsdk 'python') -Directory | Where-Object {Test-Path (Join-Path $_.FullName 'python.exe')} | Select-Object -First 1
if(!$sdkPython){throw 'Emscripten bundled Python not found'}
$env:Path="$($sdkPython.FullName);$Emsdk\upstream\emscripten;"+$env:Path
$toolchain="$Emsdk/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"
function Run([string]$Command,[string[]]$Arguments){ & $Command @Arguments; if($LASTEXITCODE -ne 0){throw "$Command failed with exit code $LASTEXITCODE"} }
if(!(Test-Path -LiteralPath "$projectRoot/vendor/opencv/CMakeLists.txt")){Run -Command 'git' -Arguments @('clone','--depth','1','--branch','4.12.0','https://github.com/opencv/opencv.git',"$projectRoot/vendor/opencv")}
Run -Command 'node' -Arguments @("$PSScriptRoot/prepare-swirski.mjs")
Run -Command 'cmake' -Arguments @('-S',"$projectRoot/vendor/opencv",'-B',"$projectRoot/build/opencv-web",'-G','Ninja',"-DCMAKE_MAKE_PROGRAM:FILEPATH=$Ninja","-DCMAKE_TOOLCHAIN_FILE=$toolchain",'-DCMAKE_BUILD_TYPE=Release','-DBUILD_LIST=core,imgproc,photo','-DBUILD_SHARED_LIBS=OFF','-DBUILD_TESTS=OFF','-DBUILD_PERF_TESTS=OFF','-DBUILD_EXAMPLES=OFF','-DBUILD_opencv_apps=OFF','-DWITH_IPP=OFF','-DWITH_OPENCL=OFF','-DWITH_PTHREADS_PF=OFF','-DWITH_ITT=OFF','-DCV_ENABLE_INTRINSICS=OFF','-DBUILD_ZLIB=OFF','-DWITH_PROTOBUF=OFF','-DOPENCV_ENABLE_MEMALIGN=OFF','-DCMAKE_CXX_FLAGS=-fexceptions','-DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY','-DCPU_BASELINE=','-DCPU_DISPATCH=','-DWITH_JPEG=OFF','-DWITH_PNG=OFF','-DWITH_TIFF=OFF','-DWITH_WEBP=OFF','-DWITH_OPENJPEG=OFF','-DWITH_OPENEXR=OFF','-DWITH_AVIF=OFF','-DWITH_JASPER=OFF','-DWITH_FFMPEG=OFF','-DWITH_V4L=OFF','-DWITH_QUIRC=OFF','-DWITH_GTK=OFF','-DWITH_GSTREAMER=OFF','-DWITH_DSHOW=OFF','-DWITH_MSMF=OFF','-DWITH_LAPACK=OFF','-DWITH_EIGEN=OFF','-DWITH_ADE=OFF','-DOPENCV_TRACE=OFF','-DBUILD_opencv_gapi=OFF')
Run -Command 'cmake' -Arguments @('--build',"$projectRoot/build/opencv-web",'--parallel','4')
Run -Command 'cmake' -Arguments @('-S',$PSScriptRoot,'-B',"$projectRoot/build/swirski-wasm",'-G','Ninja',"-DCMAKE_MAKE_PROGRAM:FILEPATH=$Ninja","-DCMAKE_TOOLCHAIN_FILE=$toolchain",'-DCMAKE_BUILD_TYPE=Release',"-DOpenCV_DIR=$projectRoot/build/opencv-web")
Run -Command 'cmake' -Arguments @('--build',"$projectRoot/build/swirski-wasm",'--parallel','4')
Run -Command 'node' -Arguments @('--test',"$projectRoot/tests/swirski-wasm.test.mjs","$projectRoot/tests/swirski-glint.test.mjs","$projectRoot/tests/swirski-production-glint.test.mjs","$projectRoot/tests/swirski-recovery.test.mjs","$projectRoot/tests/swirski-diagnostics.test.mjs","$projectRoot/tests/segmentation-fixes.test.mjs","$projectRoot/tests/ellipse-filter.test.mjs")
