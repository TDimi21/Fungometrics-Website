#!/bin/sh
# Local PHP server with limits matching player-video uploads. Run npm run dev separately.
set -eu
project_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$project_root/public"
exec php -d upload_max_filesize=100M -d post_max_size=110M -d max_execution_time=300 \
  -S 127.0.0.1:8000 "$project_root/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php"
