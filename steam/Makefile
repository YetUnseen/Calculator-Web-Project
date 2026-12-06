CXX ?= clang++
BUILD_DIR := build
OBJ_DIR := $(BUILD_DIR)/obj

SDL3_CFLAGS := $(shell pkg-config --cflags sdl3)
SDL3_LIBS := $(shell pkg-config --libs sdl3)

CXXFLAGS := -std=c++20 -O2 -Wall -Wextra -Wno-unused-parameter -Isrc $(SDL3_CFLAGS)
LDFLAGS := $(SDL3_LIBS) -framework OpenGL

STEAMWORKS ?= 0
STEAMWORKS_SDK ?= third_party/steamworks_sdk
ifeq ($(STEAMWORKS),1)
	CXXFLAGS += -DUSE_STEAMWORKS -I$(STEAMWORKS_SDK)/public
	LDFLAGS += -L$(STEAMWORKS_SDK)/redistributable_bin/osx -lsteam_api -Wl,-rpath,@executable_path
endif

APP_SRCS := $(wildcard src/*.cpp)
APP_OBJS := $(patsubst %.cpp,$(OBJ_DIR)/%.o,$(APP_SRCS))
SIM_SRCS := $(filter-out src/main.cpp,$(APP_SRCS)) $(wildcard tests/*.cpp)
SIM_OBJS := $(patsubst %.cpp,$(OBJ_DIR)/%.o,$(SIM_SRCS))

TARGET := $(BUILD_DIR)/HighwayDriveSteam
TEST_BIN := $(BUILD_DIR)/test_steam_sim

.PHONY: all test clean

all: $(TARGET)

$(TARGET): $(APP_OBJS)
	@mkdir -p $(BUILD_DIR)
	$(CXX) $(APP_OBJS) -o $@ $(LDFLAGS)
	@cp -f steam_appid.txt $(BUILD_DIR)/steam_appid.txt

$(TEST_BIN): $(SIM_OBJS)
	@mkdir -p $(BUILD_DIR)
	$(CXX) $(SIM_OBJS) -o $@ $(LDFLAGS)

test: $(TEST_BIN)
	./$(TEST_BIN)

$(OBJ_DIR)/%.o: %.cpp
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@

clean:
	rm -rf $(BUILD_DIR) *.o
