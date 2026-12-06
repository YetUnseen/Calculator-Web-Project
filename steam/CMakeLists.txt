cmake_minimum_required(VERSION 3.20)
project(HighwayDriveSteam VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(USE_STEAMWORKS "Enable Steamworks SDK integration" OFF)
set(STEAMWORKS_SDK_DIR "${CMAKE_CURRENT_SOURCE_DIR}/third_party/steamworks_sdk" CACHE PATH "Path to Steamworks SDK")

find_package(OpenGL REQUIRED)

find_package(SDL3 CONFIG QUIET)
if(NOT SDL3_FOUND)
  find_package(PkgConfig REQUIRED)
  pkg_check_modules(SDL3 REQUIRED IMPORTED_TARGET sdl3)
  set(SDL3_TARGET PkgConfig::SDL3)
else()
  set(SDL3_TARGET SDL3::SDL3)
endif()

file(GLOB APP_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/*.cpp")
set(ENGINE_SOURCES ${APP_SOURCES})
list(REMOVE_ITEM ENGINE_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/src/main.cpp")

add_library(highway_core STATIC ${ENGINE_SOURCES})
target_include_directories(highway_core PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/src")
target_link_libraries(highway_core PUBLIC ${SDL3_TARGET} OpenGL::GL)

if(MSVC)
  target_compile_options(highway_core PRIVATE /W4)
else()
  target_compile_options(highway_core PRIVATE -Wall -Wextra -Wno-unused-parameter)
endif()

if(USE_STEAMWORKS)
  target_compile_definitions(highway_core PUBLIC USE_STEAMWORKS)
  target_include_directories(highway_core PUBLIC "${STEAMWORKS_SDK_DIR}/public")
  if(APPLE)
    find_library(STEAM_API_LIB NAMES steam_api PATHS "${STEAMWORKS_SDK_DIR}/redistributable_bin/osx" REQUIRED)
  elseif(WIN32)
    find_library(STEAM_API_LIB NAMES steam_api64 PATHS "${STEAMWORKS_SDK_DIR}/redistributable_bin/win64" REQUIRED)
  else()
    find_library(STEAM_API_LIB NAMES steam_api PATHS "${STEAMWORKS_SDK_DIR}/redistributable_bin/linux64" REQUIRED)
  endif()
  target_link_libraries(highway_core PUBLIC "${STEAM_API_LIB}")
endif()

if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/main.cpp")
  add_executable(HighwayDriveSteam "${CMAKE_CURRENT_SOURCE_DIR}/src/main.cpp")
  target_link_libraries(HighwayDriveSteam PRIVATE highway_core)
  if(APPLE)
    target_link_libraries(HighwayDriveSteam PRIVATE "-framework OpenGL")
  endif()
  add_custom_command(TARGET HighwayDriveSteam POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_if_different
      "${CMAKE_CURRENT_SOURCE_DIR}/steam_appid.txt"
      "$<TARGET_FILE_DIR:HighwayDriveSteam>/steam_appid.txt"
  )
endif()

enable_testing()
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/tests/test_steam_sim.cpp")
  add_executable(test_steam_sim "${CMAKE_CURRENT_SOURCE_DIR}/tests/test_steam_sim.cpp")
  target_link_libraries(test_steam_sim PRIVATE highway_core)
  add_test(NAME SteamSimSuite COMMAND test_steam_sim)
endif()
