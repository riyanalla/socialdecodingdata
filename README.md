# socialdecodingdata
This is a website that visualizes various datasets on global social issues and a current work in progress. I have used both R and Python to create data visualizations on datasets online, and their links are included within the web page. I plan to expand the issues to more datasets, include general categories that can then be split into more specific categories, and integrate more modern data for a broader perspective.

DAT 301 Honors Project

## View locally

Open `index.html` in a browser. If your browser blocks loading the local ICE archive while using a `file://` URL, run `py -m http.server 8000` from this folder and open `http://localhost:8000`. The site has no build or install step. An internet connection is required for external sources.

The chart series are calculated at runtime from their source data in `palestine-data.js` and
`dataset-data.js`. The page loads the Tech for Palestine, Kaggle, World Happiness Report, Our World in Data, and Stanford sources, and reads the ICE apprehensions CSV from `archive (9).zip`.

The Sudan section is nested into three datasets—Food Insecurity, Armed Demonstrations, and
Civilian Targeting—and reads their CSVs from the included `archive (10).zip`.
The [Kaggle dataset page](https://www.kaggle.com/datasets/waddahali/sudan-conflict-2023-2026?resource=download) is linked as the source reference. The archive's separate political-violence file is omitted from the interface because its scope overlaps with civilian targeting. Food insecurity charts use the national IPC totals or the top-level area rows, not a sum of national estimates. The Python and R snippets shown with charts are examples of the dataset analysis code, not code executed by the page.

Each category has a loading message while its data is first fetched and processed. ZIP archives are fetched once per page session and reused when another dataset uses the same archive. The ICE archive is large, so it may take longer to load on the first load.
