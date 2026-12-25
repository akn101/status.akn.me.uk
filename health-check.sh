# In the original repository we'll just print the result of status checks,
# without committing. This avoids generating several commits that would make
# later upstream merges messy for anyone who forked us.
commit=true
origin=$(git remote get-url origin)
if [[ $origin == *statsig-io/statuspage* ]]
then
  commit=false
fi

KEYSARRAY=()
URLSARRAY=()

urlsConfig="./urls.cfg"
echo "Reading $urlsConfig"
while IFS= read -r line || [[ -n "$line" ]]
do
  line="${line%$'\r'}"
  if [[ -z "$line" || "$line" == \#* ]]; then
    continue
  fi
  key="${line%%=*}"
  url="${line#*=}"
  key="${key#"${key%%[![:space:]]*}"}"
  key="${key%"${key##*[![:space:]]}"}"
  url="${url#"${url%%[![:space:]]*}"}"
  url="${url%"${url##*[![:space:]]}"}"
  if [[ -z "$key" || -z "$url" ]]; then
    continue
  fi
  echo "  $key=$url"
  KEYSARRAY+=("$key")
  URLSARRAY+=("$url")
done < "$urlsConfig"

echo "***********************"
echo "Starting health checks with ${#KEYSARRAY[@]} configs:"

mkdir -p logs

for (( index=0; index < ${#KEYSARRAY[@]}; index++))
do
  key="${KEYSARRAY[index]}"
  url="${URLSARRAY[index]}"
  echo "  $key=$url"

  for i in 1 2 3 4;
  do
    response=$(curl --connect-timeout 5 --max-time 10 --write-out '%{http_code}' --silent --output /dev/null "$url" || true)
    if [[ "$response" =~ ^[0-9]+$ ]] && { [ "$response" -eq 200 ] || [ "$response" -eq 202 ] || [ "$response" -eq 204 ] || [ "$response" -eq 301 ] || [ "$response" -eq 302 ] || [ "$response" -eq 303 ] || [ "$response" -eq 307 ] || [ "$response" -eq 308 ]; }; then
      result="success"
    else
      result="failed"
    fi
    if [ "$result" = "success" ]; then
      break
    fi
    sleep 5
  done
  dateTime=$(date +'%Y-%m-%d %H:%M')
  if [[ $commit == true ]]
  then
    echo "$dateTime, $result" >> "logs/${key}_report.log"
    # By default we keep 2000 last log entries.  Feel free to modify this to meet your needs.
    echo "$(tail -2000 "logs/${key}_report.log")" > "logs/${key}_report.log"
  else
    echo "    $dateTime, $result"
  fi
done

if [[ $commit == true ]]
then
  # Let's make Vijaye the most productive person on GitHub.
  git config --global user.name 'Ahnaf Kabir'
  git config --global user.email 'kabir.a@akn.me.uk'
  git add -A --force logs/
  if ! git diff --quiet --staged; then
    git commit -m '[Automated] Update Health Check Logs'
    git pull --rebase origin main
    git push || (git pull --rebase origin main && git push)
  else
    echo "No log changes to commit."
  fi
fi
