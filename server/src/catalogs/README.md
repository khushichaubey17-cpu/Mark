# Location suggestions

`cities.json` is a bundled snapshot of [GeoNames cities15000 and admin1CodesASCII](https://download.geonames.org/export/dump/), downloaded on 2026-11-10.

Data is provided by [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), without warranty. Modified for this app: selected city name, ASCII name, region, country code, population and identifier fields; sorted by population; omitted coordinates and alternate names. Region names are retained separately.

This is a city and region suggestion catalogue, not a live address resolver. It does not include every town or neighbourhood. Users can add custom locations. Typing suggestions makes no external geocoder, Google or model calls.

City rows: `[name, asciiName, region, countryCode, population, geonameId]`.
Region rows: `[countryCode.admin1Code, name]`.
