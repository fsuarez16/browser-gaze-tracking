cmake_minimum_required(VERSION 3.16)
project(swirski_browser LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
find_package(OpenCV REQUIRED COMPONENTS core imgproc photo)
set(PORT_SOURCE "${CMAKE_CURRENT_SOURCE_DIR}/../build/swirski-src")
add_executable(swirski wrapper.cpp "${PORT_SOURCE}/PupilTracker.cpp" "${PORT_SOURCE}/cvx.cpp" "${PORT_SOURCE}/utils.cpp")
target_include_directories(swirski PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${PORT_SOURCE}" ${OpenCV_INCLUDE_DIRS})
target_link_libraries(swirski PRIVATE ${OpenCV_LIBS})
target_compile_options(swirski PRIVATE -O3 -fexceptions)
target_link_options(swirski PRIVATE -O3 -fexceptions --no-entry
 "-sEXPORTED_FUNCTIONS=['_swirski_detect','_swirski_abi_version','_swirski_diagnostic','_swirski_inpaint','_malloc','_free']"
 "-sEXPORTED_RUNTIME_METHODS=['HEAPU8','HEAPF64']"
 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node
 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=268435456 -sSTACK_SIZE=2097152
 -sFILESYSTEM=0)
set_target_properties(swirski PROPERTIES SUFFIX ".js" RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/../wasm")
