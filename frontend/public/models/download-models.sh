#!/usr/bin/env sh
set -eu
BASE='https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models'
curl -L "$BASE/Box/glTF-Binary/Box.glb" -o box.glb
curl -L "$BASE/Fox/glTF-Binary/Fox.glb" -o fox.glb