const DATA_URLS={
 stem:"https://www.kaggle.com/api/v1/datasets/download/bismasajjad/womens-representation-in-global-stem-education",
 happy:"https://raw.githubusercontent.com/ModelOriented/modelStudio/master/data-raw/2019.csv",
 poverty:"https://ourworldindata.org/grapher/poverty-share-on-less-than-30-per-day-2011-ppp.csv?time=1981..2019",
 gun:"https://raw.githubusercontent.com/leahwelch/leahwelch.github.io/master/templates/MapTemplate/data/mass_shooting_events_stanford_msa_release_06142016.csv"
};
const POVERTY_COLUMN="Share of population in poverty ($30 a day)";
const GUN_SOURCE="Stanford MSA mass-shooting dataset, 1966–2016 base CSV. These records do not represent all gun violence.";
const ICE_ENTRY="arrests/csv/arrests-latest.csv";
const ICE_SOURCE="User-provided archive (archive (9).zip), arrests/csv/arrests-latest.csv";
const SUDAN_FOOD_FILE="ipc_acute_food_insecurity.csv";
const SUDAN_DEMONSTRATIONS_FILE="sudan_demonstrations.csv";
const SUDAN_CIVILIAN_FILE="sudan_civilian_targeting.csv";
const datasetPromises=new Map();
const archivePromises=new Map();

function parseDatasetCsv(text){
 const rows=[];
 let row=[],field="",quoted=false;
 text=text.replace(/^\uFEFF/,"");
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(quoted){
   if(char==='"'&&text[i+1]==='"'){field+='"';i++}
   else if(char==='"')quoted=false;
   else field+=char;
  }else if(char==='"')quoted=true;
  else if(char===","){row.push(field);field=""}
  else if(char==="\n"){row.push(field);rows.push(row);row=[];field=""}
  else if(char!=="\r")field+=char;
 }
 if(quoted)throw new Error("The dataset contains an unterminated CSV field.");
 if(field.length||row.length){row.push(field);rows.push(row)}
 const headerIndex=rows.findIndex(candidate=>candidate.some(value=>value.trim()!==""));
 if(headerIndex<0)throw new Error("The dataset CSV is empty.");
 const headers=rows[headerIndex].map((header,index)=>header.trim()||(index===0?"Entity":`column_${index+1}`));
 return rows.slice(headerIndex+1).filter(values=>values.some(value=>value!=="")).map((values,index)=>{
  if(values.length!==headers.length)throw new Error(`Dataset CSV row ${headerIndex+index+2} has ${values.length} fields; expected ${headers.length}.`);
  const record={};
  headers.forEach((header,column)=>record[header]=values[column]);
  return record;
 });
}

function numberOf(value){
 if(value===undefined||value===null||String(value).trim()==="")return null;
 const number=Number(value);
 return Number.isFinite(number)?number:null;
}

function requireColumns(records,columns){
 const first=records[0];
 if(!first)throw new Error("The downloaded dataset contains no records.");
 const missing=columns.filter(column=>!(column in first));
 if(missing.length)throw new Error(`The downloaded dataset is missing columns: ${missing.join(", ")}.`);
}

async function fetchResponse(url){
 const response=await fetch(url);
 if(!response.ok)throw new Error(`Dataset request returned HTTP ${response.status}.`);
 return response;
}

async function fetchCsv(url){
 return parseDatasetCsv(await (await fetchResponse(url)).text());
}

function fetchArchive(url){
 if(!archivePromises.has(url)){
  archivePromises.set(url,fetchResponse(url).then(response=>response.arrayBuffer()).catch(error=>{archivePromises.delete(url);throw error}));
 }
 return archivePromises.get(url);
}

async function fetchZipEntry(url,entryName){
 const buffer=await fetchArchive(url);
 if(buffer.byteLength<22)throw new Error("The downloaded archive is too small to be a ZIP file.");
 const view=new DataView(buffer);
 let end=-1;
 for(let offset=view.byteLength-22;offset>=Math.max(0,view.byteLength-65557);offset--){
  if(view.getUint32(offset,true)===0x06054b50){end=offset;break}
 }
 if(end<0)throw new Error("The downloaded file has no ZIP directory.");
 let offset=view.getUint32(end+16,true);
 const entries=view.getUint16(end+10,true);
 let entry=null;
 for(let index=0;index<entries;index++){
  if(view.getUint32(offset,true)!==0x02014b50)throw new Error("The ZIP directory is malformed.");
  const nameLength=view.getUint16(offset+28,true);
  const extraLength=view.getUint16(offset+30,true);
  const commentLength=view.getUint16(offset+32,true);
  const name=new TextDecoder().decode(new Uint8Array(buffer,offset+46,nameLength));
  if(name===entryName||name.endsWith(`/${entryName}`)){
   let compressedSize=view.getUint32(offset+20,true);
   let uncompressedSize=view.getUint32(offset+24,true);
   let localOffset=view.getUint32(offset+42,true);
   const extraStart=offset+46+nameLength,extraEnd=extraStart+extraLength;
   for(let field=extraStart;field+4<=extraEnd;){
    const id=view.getUint16(field,true),size=view.getUint16(field+2,true);
    if(id===1){
     let valueOffset=field+4;
     const readZip64=()=>{
      if(valueOffset+8>field+4+size)throw new Error("The ZIP64 entry metadata is incomplete.");
      const low=view.getUint32(valueOffset,true),high=view.getUint32(valueOffset+4,true);
      valueOffset+=8;
      const value=high*4294967296+low;
      if(!Number.isSafeInteger(value))throw new Error("The ZIP64 entry is too large for this browser.");
      return value;
     };
     if(uncompressedSize===0xffffffff)uncompressedSize=readZip64();
     if(compressedSize===0xffffffff)compressedSize=readZip64();
     if(localOffset===0xffffffff)localOffset=readZip64();
     break;
    }
    field+=4+size;
   }
   if(compressedSize===0xffffffff||uncompressedSize===0xffffffff||localOffset===0xffffffff)throw new Error("The ZIP64 entry is missing its size metadata.");
   entry={
    method:view.getUint16(offset+10,true),
    compressedSize,
    uncompressedSize,
    localOffset
   };
   break;
  }
  offset+=46+nameLength+extraLength+commentLength;
 }
 if(!entry)throw new Error(`The archive does not contain ${entryName}.`);
 const local=new DataView(buffer,entry.localOffset);
 if(local.getUint32(0,true)!==0x04034b50)throw new Error("The ZIP entry is malformed.");
 const dataOffset=entry.localOffset+30+local.getUint16(26,true)+local.getUint16(28,true);
 const compressed=new Uint8Array(buffer,dataOffset,entry.compressedSize);
 let bytes;
 if(entry.method===0)bytes=compressed;
 else if(entry.method===8){
  if(typeof DecompressionStream==="undefined")throw new Error("This browser cannot decompress the dataset archive.");
  const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  bytes=new Uint8Array(await new Response(stream).arrayBuffer());
 }else throw new Error(`The ZIP archive uses unsupported compression method ${entry.method}.`);
 if(bytes.byteLength!==entry.uncompressedSize)throw new Error("The extracted dataset size does not match the ZIP directory.");
 return parseDatasetCsv(new TextDecoder().decode(bytes));
}

function grouped(records,key,columns){
 const groups=new Map();
 for(const record of records){
  const label=String(record[key]??"").trim();
  if(!label)continue;
  const values=groups.get(label)||columns.map(()=>[]);
  columns.forEach((column,index)=>{
   const value=numberOf(record[column]);
   if(value!==null)values[index].push(value);
  });
  groups.set(label,values);
 }
 return [...groups].map(([label,series])=>({
  label,
  values:series.map(values=>values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null)
 }));
}

function round(value,digits=1){
 const factor=10**digits;
 return Math.round((value+Number.EPSILON)*factor)/factor;
}

function pythonCode(text){return text.trim()}

async function loadStem(){
 const records=await fetchZipEntry(DATA_URLS.stem,"women_in_stem.csv");
 const columns=["Country","STEM Fields","Year","Female Enrollment (%)","Female Graduation Rate (%)"];
 requireColumns(records,columns);
 const valid=records.filter(record=>numberOf(record["Female Enrollment (%)"])!==null);
 const byCountry=grouped(valid,"Country",columns.slice(3,5))
  .filter(group=>group.values.every(value=>value!==null))
  .sort((a,b)=>b.values[0]-a.values[0])
  .slice(0,6);
 const byField=grouped(valid,"STEM Fields",columns.slice(3,5))
  .filter(group=>group.values.every(value=>value!==null))
  .sort((a,b)=>b.values[0]-a.values[0]);
 const byYear=grouped(valid,"Year",columns.slice(3,5))
  .filter(group=>group.values.every(value=>value!==null))
  .sort((a,b)=>Number(a.label)-Number(b.label));
 const source=`Kaggle, Women’s Representation in Global STEM Education (bismasajjad); ${records.length.toLocaleString()} dataset rows`;
 const countryCode=pythonCode(`
import kagglehub, os
import pandas as pd
import matplotlib.pyplot as plt

path = kagglehub.dataset_download("bismasajjad/womens-representation-in-global-stem-education")
df = pd.read_csv(os.path.join(path, "women_in_stem.csv"))
by_country = df.groupby("Country")[["Female Enrollment (%)", "Female Graduation Rate (%)"]].mean()
by_country = by_country.sort_values("Female Enrollment (%)", ascending=False).head(6)
print(by_country)
by_country.plot(kind="bar", color=["#9d4f4f", "#50717a"])
plt.ylabel("%")
plt.show()`);
 const fieldCode=pythonCode(`
import kagglehub, os
import pandas as pd
import matplotlib.pyplot as plt

path = kagglehub.dataset_download("bismasajjad/womens-representation-in-global-stem-education")
df = pd.read_csv(os.path.join(path, "women_in_stem.csv"))
by_field = df.groupby("STEM Fields")[["Female Enrollment (%)", "Female Graduation Rate (%)"]].mean()
by_field = by_field.sort_values("Female Enrollment (%)", ascending=False)
print(by_field)
by_field.plot(kind="bar", color=["#9d4f4f", "#50717a"])
plt.ylabel("%")
plt.show()`);
 const yearCode=pythonCode(`
import kagglehub, os
import pandas as pd
import matplotlib.pyplot as plt

path = kagglehub.dataset_download("bismasajjad/womens-representation-in-global-stem-education")
df = pd.read_csv(os.path.join(path, "women_in_stem.csv"))
by_year = df.groupby("Year")[["Female Enrollment (%)", "Female Graduation Rate (%)"]].mean()
print(by_year)
by_year.plot(marker="o", color=["#9d4f4f", "#50717a"])
plt.xlabel("year")
plt.ylabel("%")
plt.show()`);
 return [
  {t:"Enrollment by country",d:"Top six countries by average female enrollment across the dataset’s years and fields.",src:source,x:"Country",y:"Enrollment %",y2:"Graduation %",unit:"%",type:"bar",labels:byCountry.map(group=>group.label),values:byCountry.map(group=>round(group.values[0])),v2:byCountry.map(group=>round(group.values[1])),code:countryCode},
  {t:"Enrollment by field",d:"Average female enrollment and graduation rates by STEM field, calculated from the downloaded rows.",src:source,x:"Field",y:"Enrollment %",y2:"Graduation %",unit:"%",type:"bar",labels:byField.map(group=>group.label),values:byField.map(group=>round(group.values[0])),v2:byField.map(group=>round(group.values[1])),code:fieldCode},
  {t:"Trend over time",d:"Average female enrollment and graduation rates by year across countries and fields.",src:source,x:"Year",y:"Enrollment %",y2:"Graduation %",unit:"%",type:"line",labels:byYear.map(group=>group.label),values:byYear.map(group=>round(group.values[0])),v2:byYear.map(group=>round(group.values[1])),labelStep:3,code:yearCode}
 ];
}

async function loadHappiness(){
 const records=await fetchCsv(DATA_URLS.happy);
 requireColumns(records,["Country or region","Score"]);
 const countries=records.map(record=>({label:record["Country or region"],value:numberOf(record.Score)}))
  .filter(record=>record.label&&record.value!==null);
 if(!countries.length)throw new Error("The World Happiness CSV has no country scores.");
 const source="World Happiness Report 2019; Gallup World Poll life evaluations averaged over 2016–2018 (CSV mirror)";
 const topCode=pythonCode(`
import pandas as pd
import matplotlib.pyplot as plt

url = "${DATA_URLS.happy}"
df = pd.read_csv(url)
top = df.nlargest(5, "Score").sort_values("Score", ascending=False)
print(top[["Country or region", "Score"]])
top.plot(kind="barh", x="Country or region", y="Score", legend=False)
plt.xlabel("average life evaluation (0–10)")
plt.show()`);
 const bottomCode=pythonCode(`
import pandas as pd
import matplotlib.pyplot as plt

url = "${DATA_URLS.happy}"
df = pd.read_csv(url)
bottom = df.nsmallest(5, "Score").sort_values("Score", ascending=False)
print(bottom[["Country or region", "Score"]])
bottom.plot(kind="barh", x="Country or region", y="Score", legend=False)
plt.xlabel("average life evaluation (0–10)")
plt.show()`);
 const top=[...countries].sort((a,b)=>b.value-a.value).slice(0,5);
 const bottom=[...countries].sort((a,b)=>a.value-b.value).slice(0,5);
 return [
  {t:"Top five countries",d:"The five highest average life evaluations in the 2019 report, based on 2016–2018. People rated their lives on the Cantril ladder from 0 (worst possible) to 10 (best possible).",src:source,x:"Country",y:"Life evaluation (0–10)",unit:"",type:"barh",labels:top.map(item=>item.label),values:top.map(item=>item.value),precision:3,tickDecimals:1,code:topCode},
  {t:"Bottom five countries",d:"The five lowest country scores in the same report. Scores are self-reported life evaluations from 0 (worst possible) to 10 (best possible).",src:source,x:"Country",y:"Life evaluation (0–10)",unit:"",type:"barh",labels:bottom.map(item=>item.label),values:bottom.map(item=>item.value),precision:3,tickDecimals:1,code:bottomCode}
 ];
}

function median(values){
 const sorted=[...values].sort((a,b)=>a-b);
 const middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}

async function loadPoverty(){
 const records=await fetchCsv(DATA_URLS.poverty);
 requireColumns(records,["Entity","Code","Year",POVERTY_COLUMN]);
 const countries=records.filter(record=>record.Code&&numberOf(record.Year)!==null&&numberOf(record[POVERTY_COLUMN])!==null);
 const byYear=new Map();
 countries.filter(record=>Number(record.Year)>=1981&&Number(record.Year)<=2019).forEach(record=>{
  const year=String(Number(record.Year)),values=byYear.get(year)||[];
  values.push(numberOf(record[POVERTY_COLUMN]));
  byYear.set(year,values);
 });
 const medianSeries=[...byYear].sort((a,b)=>Number(a[0])-Number(b[0]));
 const countryRecords=countries.filter(record=>!record.Code.startsWith("OWID_"));
 const records2019=countryRecords.filter(record=>Number(record.Year)===2019);
 const lowest2019=records2019.slice()
  .sort((a,b)=>numberOf(a[POVERTY_COLUMN])-numberOf(b[POVERTY_COLUMN]))
  .slice(0,10);
 const highest2019=records2019.slice()
  .sort((a,b)=>numberOf(b[POVERTY_COLUMN])-numberOf(a[POVERTY_COLUMN]))
  .slice(0,10);
 if(!medianSeries.length||lowest2019.length<10||highest2019.length<10)throw new Error("The poverty dataset is missing data needed for one or more charts.");
 const thresholdNote="The $30 line reflects poverty thresholds used in high-income countries. It is in 2011 international dollars, adjusted for inflation and differences in living costs between countries, but it is not $30 in today's U.S. dollars.";
 const source="Our World in Data, share of population living below the $30-a-day poverty line (2011 PPP)";
 const url=DATA_URLS.poverty.replace("?time=1981..2019","");
 const medianCode=pythonCode(`
import pandas as pd
import matplotlib.pyplot as plt

url = "${url}"
df = pd.read_csv(url)
column = "${POVERTY_COLUMN}"
countries = df[df["Code"].notna() & (df["Code"] != "")]
median = countries[countries["Year"].between(1981, 2019)].groupby("Year")[column].median()
print(median)
median.plot(marker="o")
plt.ylabel("share below $30/day (%)")
plt.show()`);
 const lowestCode=pythonCode(`
import pandas as pd
import matplotlib.pyplot as plt

url = "${url}"
df = pd.read_csv(url)
column = "${POVERTY_COLUMN}"
country_rows = df[df["Code"].notna() & (df["Code"] != "")]
country_rows = country_rows[~country_rows["Code"].str.startswith("OWID_")]
lowest = country_rows[country_rows["Year"] == 2019].nsmallest(10, column).sort_values(column, ascending=False)
print(lowest[["Entity", column]])
lowest.plot(kind="barh", x="Entity", y=column, legend=False)
plt.xlabel("share below $30/day (%)")
plt.show()`);
 const highestCode=pythonCode(`
import pandas as pd
import matplotlib.pyplot as plt

url = "${url}"
df = pd.read_csv(url)
column = "${POVERTY_COLUMN}"
country_rows = df[df["Code"].notna() & (df["Code"] != "")]
country_rows = country_rows[~country_rows["Code"].str.startswith("OWID_")]
highest = country_rows[country_rows["Year"] == 2019].nlargest(10, column).sort_values(column)
print(highest[["Entity", column]])
highest.plot(kind="barh", x="Entity", y=column, legend=False)
plt.xlabel("share below $30/day (%)")
plt.show()`);
 return [
  {t:"Median over time",d:`For each year, this shows the median country share living below $30 a day, using countries with data (1981–2019). ${thresholdNote}`,src:source,x:"Year",y:"Share below $30/day",unit:"%",type:"line",labels:medianSeries.map(([year])=>year),values:medianSeries.map(([,values])=>round(median(values))),labelStep:5,code:medianCode},
  {t:"Lowest 10 in 2019",d:`Ten countries with the lowest share of people living below $30 a day in the 2019 data. ${thresholdNote}`,src:source,x:"Country",y:"Share below $30/day",unit:"%",type:"barh",labels:lowest2019.map(record=>record.Entity),values:lowest2019.map(record=>round(numberOf(record[POVERTY_COLUMN]))),code:lowestCode},
  {t:"Highest 10 in 2019",d:`Ten countries with the highest share of people living below $30 a day in the 2019 data. ${thresholdNote}`,src:source,x:"Country",y:"Share below $30/day",unit:"%",type:"barh",labels:highest2019.map(record=>record.Entity),values:highest2019.map(record=>round(numberOf(record[POVERTY_COLUMN]))),code:highestCode}
 ];
}

function parseUsDate(value){
 const parts=String(value||"").split("/");
 if(parts.length!==3)return null;
 let year=Number(parts[2]);
 if(parts[2].length===2)year+=year>=50?1900:2000;
 const date=new Date(Date.UTC(year,Number(parts[0])-1,Number(parts[1])));
 return Number.isNaN(date.getTime())?null:date;
}

async function loadGunViolence(){
 const records=await fetchCsv(DATA_URLS.gun);
 requireColumns(records,["State","Date","Total Number of Fatalities"]);
 const stateRecords=records.filter(record=>record.State.trim());
 const stateCounts=new Map();
 stateRecords.forEach(record=>stateCounts.set(record.State,(stateCounts.get(record.State)||0)+1));
 const states=[...stateCounts].map(([label,value])=>({label,value})).sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label));
 if(states.length<5)throw new Error("The gun-violence dataset has fewer than five states.");
 const cutoff=states[4].value,topStates=states.filter(state=>state.value>=cutoff);
 const stateTotal=states.reduce((sum,state)=>sum+state.value,0);
 const dates=records.map(record=>parseUsDate(record.Date)).filter(Boolean);
 if(!dates.length)throw new Error("The gun-violence dataset has no valid incident dates.");
 const minYear=Math.min(...dates.map(date=>date.getUTCFullYear()));
 const maxYear=Math.max(...dates.map(date=>date.getUTCFullYear()));
 const annual=new Map();
 dates.forEach(date=>{const year=date.getUTCFullYear();annual.set(year,(annual.get(year)||0)+1)});
 const years=Array.from({length:maxYear-minYear+1},(_,index)=>minYear+index);
 const fatalities=records.map(record=>numberOf(record["Total Number of Fatalities"])).filter(value=>value!==null);
 if(!fatalities.length)throw new Error("The gun-violence dataset has no recorded fatality counts.");
 const underTen=fatalities.filter(value=>value<10).length;
 const source=`${GUN_SOURCE} The file contains ${records.length.toLocaleString()} rows.`;
 const statesCode=pythonCode(`
library(dplyr)
library(ggplot2)

url <- "${DATA_URLS.gun}"
shootings <- read.csv(url, stringsAsFactors = FALSE)
state_counts <- shootings %>% filter(!is.na(State), State != "") %>% count(State, sort = TRUE)
cutoff <- state_counts$n[5]
top_states <- state_counts %>% filter(n >= cutoff) %>% arrange(desc(n), State)
print(top_states)
top_share <- 100 * sum(top_states$n) / sum(state_counts$n)
cat(sprintf("Share, including ties: %.1f%%\\n", top_share))
ggplot(top_states, aes(x = reorder(State, n), y = n)) +
  geom_col(fill = "#9d4f4f") + coord_flip() +
  labs(x = NULL, y = "Recorded incidents")`);
 const yearCode=pythonCode(`
library(dplyr)
library(ggplot2)

url <- "${DATA_URLS.gun}"
shootings <- read.csv(url, stringsAsFactors = FALSE)
date_text <- as.character(shootings$Date)
dates <- as.Date(date_text, format = "%m/%d/%Y")
missing <- is.na(dates)
dates[missing] <- as.Date(date_text[missing], format = "%m/%d/%y")
year_counts <- data.frame(Year = as.integer(format(dates, "%Y"))) %>%
  filter(!is.na(Year)) %>% count(Year)
all_years <- data.frame(Year = min(year_counts$Year):max(year_counts$Year))
year_counts <- merge(all_years, year_counts, by = "Year", all.x = TRUE)
year_counts$n[is.na(year_counts$n)] <- 0L
print(year_counts)
ggplot(year_counts, aes(x = Year, y = n)) +
  geom_col(fill = "#9d4f4f") +
  labs(x = "Year", y = "Recorded incidents")`);
 const fatalitiesCode=pythonCode(`
library(dplyr)
library(ggplot2)

url <- "${DATA_URLS.gun}"
shootings <- read.csv(url, stringsAsFactors = FALSE)
counts <- data.frame(
  fatalities = as.numeric(shootings[["Total Number of Fatalities"]])
) %>%
  filter(!is.na(fatalities)) %>%
  mutate(group = ifelse(fatalities < 10, "Fewer than 10", "10 or more")) %>%
  count(group)
print(counts)
ggplot(counts, aes(x = group, y = n)) +
  geom_col(fill = "#9d4f4f") +
  labs(x = "Fatalities", y = "Recorded incidents")`);
 const roundedRows=Math.round(100*topStates.reduce((sum,state)=>sum+state.value,0)/stateTotal);
 return [
  {t:"Top states by recorded incidents",d:`The five states with the most recorded incidents, including ties, account for ${roundedRows}% of records with a state listed.`,src:source,x:"State",y:"Recorded incidents",unit:"",type:"barh",labels:topStates.map(state=>state.label),values:topStates.map(state=>state.value),stats:false,language:"R",code:statesCode},
  {t:"Incidents recorded by year",d:`Incident counts by year in the available ${minYear}–${maxYear} dataset. These are counts in this file, not population-adjusted risk or a measure of all gun violence.`,src:source,x:"Year",y:"Recorded incidents",unit:"",type:"bar",labels:years.map(String),labelStep:5,values:years.map(year=>annual.get(year)||0),stats:false,language:"R",code:yearCode},
  {t:"Fatalities per incident",d:`${fatalities.length.toLocaleString()} records have fatality counts; ${underTen.toLocaleString()} (${(100*underTen/fatalities.length).toFixed(1)}%) list fewer than 10 fatalities.`,src:source,x:"Fatalities",y:"Recorded incidents",unit:"",type:"bar",labels:["Fewer than 10","10 or more"],values:[underTen,fatalities.length-underTen],stats:false,language:"R",code:fatalitiesCode}
 ];
}

async function loadIce(){
 const url=new URL("./archive%20(9).zip",window.location.href).href;
 const records=await fetchZipEntry(url,ICE_ENTRY);
 requireColumns(records,["apprehension_date","citizenship_country"]);
 const years=new Map();
 const citizenships=new Map();
 let firstTimestamp=Infinity,lastTimestamp=-Infinity;
 records.forEach(record=>{
  const date=new Date(record.apprehension_date);
  if(!Number.isNaN(date.getTime())){
   const timestamp=date.getTime(),year=date.getUTCFullYear();
   firstTimestamp=Math.min(firstTimestamp,timestamp);
   lastTimestamp=Math.max(lastTimestamp,timestamp);
   years.set(year,(years.get(year)||0)+1);
  }
  const country=record.citizenship_country.trim();
  if(country)citizenships.set(country,(citizenships.get(country)||0)+1);
 });
 if(!Number.isFinite(firstTimestamp))throw new Error("The ICE archive has no valid apprehension dates.");
 const orderedYears=[...years].sort((a,b)=>a[0]-b[0]);
 const topCitizenships=[...citizenships].map(([label,value])=>({label,value}))
  .sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label)).slice(0,10);
 if(!topCitizenships.length)throw new Error("The ICE archive has no citizenship values.");
 const firstDate=new Date(firstTimestamp).toISOString().slice(0,10);
 const lastDate=new Date(lastTimestamp).toISOString().slice(0,10);
 const yearCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (9).zip") as archive:
    with archive.open("${ICE_ENTRY}") as csv_file:
        df = pd.read_csv(csv_file, parse_dates=["apprehension_date"])
records = df.groupby(df["apprehension_date"].dt.year).size()
print(records)
records.plot(kind="bar", color="#bd718c")
plt.ylabel("records in supplied extract")
plt.show()`);
 const citizenshipCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (9).zip") as archive:
    with archive.open("${ICE_ENTRY}") as csv_file:
        df = pd.read_csv(csv_file)
counts = df["citizenship_country"].value_counts().head(10)
print(counts)
counts.sort_values().plot(kind="barh", color="#bd718c")
plt.xlabel("records in supplied extract")
plt.show()`);
 const source=`${ICE_SOURCE}; ${records.length.toLocaleString()} rows dated ${firstDate} to ${lastDate}.`;
 return [
  {t:"Apprehension records by year",d:`Apprehension records by reported year from September 2023 to October 2025. These are records, not unique people.`,src:source,x:"Year",y:"Apprehension records",unit:"",type:"bar",labels:orderedYears.map(([year])=>String(year)),values:orderedYears.map(([,count])=>count),code:yearCode},
  {t:"Top citizenships in records",d:"Most common citizenships in the extract. Counts are records, not unique people.",src:source,x:"Citizenship",y:"Records",unit:"",type:"barh",labels:topCitizenships.map(item=>item.label),values:topCitizenships.map(item=>item.value),code:citizenshipCode}
 ];
}

const SUDAN_MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const SUDAN_PHASE_FIELDS=["phase_1","phase_2","phase_3","phase_4","phase_5"];

function sudanArchiveUrl(){
 return new URL("./archive%20(10).zip",window.location.href).href;
}

function sudanMonthNumber(value){
 const numeric=numberOf(value);
 if(numeric!==null&&Number.isInteger(numeric)&&numeric>=1&&numeric<=12)return numeric;
 const normalized=String(value||"").trim().toLowerCase();
 const index=SUDAN_MONTHS.findIndex(month=>month.toLowerCase()===normalized||month.slice(0,3).toLowerCase()===normalized.slice(0,3));
 return index<0?null:index+1;
}

function sudanPeriod(record){
 const year=numberOf(record.Year),month=sudanMonthNumber(record.Month);
 if(year===null||!Number.isInteger(year)||month===null)return null;
 return {year,month,key:`${year}-${String(month).padStart(2,"0")}`};
}

function sudanPeriodLabel(key){
 const [year,month]=key.split("-").map(Number);
 return `${SUDAN_MONTHS[month-1].slice(0,3)} ${year}`;
}

function aggregateSudanMetric(records,metric){
 const yearly=new Map(),monthly=new Map(),yearMonths=new Map();
 let validValues=0;
 for(const record of records){
  const period=sudanPeriod(record);
  if(!period)continue;
  const months=yearMonths.get(period.year)||new Set();
  months.add(period.month);
  yearMonths.set(period.year,months);
  const value=numberOf(record[metric]);
  if(value===null)continue;
  validValues++;
  yearly.set(period.year,(yearly.get(period.year)||0)+value);
  monthly.set(period.key,(monthly.get(period.key)||0)+value);
 }
 if(!validValues||!yearMonths.size)throw new Error(`The Sudan dataset has no valid ${metric} values with year and month fields.`);
 const periods=[...yearMonths].flatMap(([year,months])=>[...months].map(month=>`${year}-${String(month).padStart(2,"0")}`)).sort();
 return {yearly,monthly,yearMonths,firstPeriod:periods[0],lastPeriod:periods[periods.length-1]};
}

function latestCompleteSudanYear(summary){
 const complete=[...summary.yearMonths].filter(([,months])=>months.size===12).map(([year])=>year);
 return complete.length?Math.max(...complete):Math.max(...summary.yearMonths.keys());
}

function sudanCoverageNote(summary){
 const latestYear=Math.max(...summary.yearMonths.keys());
 const months=summary.yearMonths.get(latestYear).size;
 const latestYearNote=months<12?`${latestYear} only has the first ${months} months represented.`:`All 12 months are represented in ${latestYear}.`;
 return `${latestYearNote} Records cover ${sudanPeriodLabel(summary.firstPeriod)} to ${sudanPeriodLabel(summary.lastPeriod)}.`;
}

function topSudanAreas(records,year,metric){
 const totals=new Map();
 for(const record of records){
  if(Number(record.Year)!==year)continue;
  const area=String(record.Admin1||"").trim(),value=numberOf(record[metric]);
  if(!area||value===null)continue;
  totals.set(area,(totals.get(area)||0)+value);
 }
 return [...totals].map(([label,value])=>({label,value}))
  .filter(item=>item.value>0)
  .sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label))
  .slice(0,10);
}

function sudanDatasetSource(file,records,summary){
 return `User-provided archive (archive (10).zip), ${file}; ${records.length.toLocaleString()} rows covering ${sudanPeriodLabel(summary.firstPeriod)} to ${sudanPeriodLabel(summary.lastPeriod)}.`;
}

function buildSudanDemonstrationTopics(records){
 const file="sudan_demonstrations.csv";
 const summary=aggregateSudanMetric(records,"Events");
 const years=[...summary.yearly.keys()].sort((a,b)=>a-b);
 const selectedYear=latestCompleteSudanYear(summary);
 const selectedMonths=summary.yearMonths.get(selectedYear);
 const areas=topSudanAreas(records,selectedYear,"Events");
 if(!areas.length)throw new Error(`The demonstrations dataset has no ${selectedYear} administrative-area event totals.`);
 const source=sudanDatasetSource(file,records,summary);
 const coverage=sudanCoverageNote(summary);
 const yearCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${file}") as csv_file:
        df = pd.read_csv(csv_file)
annual = df.groupby("Year")["Events"].sum().sort_index()
print(annual)
annual.plot(marker="o", color="#9d4f4f")
plt.ylabel("recorded armed-demonstration events")
plt.tight_layout()
plt.show()`);
 const areaCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${file}") as csv_file:
        df = pd.read_csv(csv_file)
df["Year"] = pd.to_numeric(df["Year"])
month_counts = df.groupby("Year")["Month"].nunique()
complete_years = month_counts[month_counts == 12].index
year = int(max(complete_years)) if len(complete_years) else int(month_counts.index.max())
areas = df[df["Year"] == year].groupby("Admin1")["Events"].sum().nlargest(10).sort_values()
print(areas)
areas.plot(kind="barh", color="#9d4f4f")
plt.xlabel("recorded events")
plt.tight_layout()
plt.show()`);
 const monthCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${file}") as csv_file:
        df = pd.read_csv(csv_file)
df["Year"] = pd.to_numeric(df["Year"])
month_counts = df.groupby("Year")["Month"].nunique()
complete_years = month_counts[month_counts == 12].index
year = int(max(complete_years)) if len(complete_years) else int(month_counts.index.max())
month_order = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
monthly = df[df["Year"] == year].groupby("Month")["Events"].sum().reindex(month_order, fill_value=0)
print(monthly)
monthly.plot(kind="bar", color="#9d4f4f")
plt.ylabel("recorded armed-demonstration events")
plt.tight_layout()
plt.show()`);
 return [
  {t:"Armed demonstrations by year",d:`Annual totals summed from monthly area records. ${coverage}`,src:source,x:"Year",y:"Recorded events",unit:"",type:"line",labels:years.map(String),labelStep:3,values:years.map(year=>summary.yearly.get(year)),stats:false,code:yearCode},
  {t:`Top areas in ${selectedYear}`,d:`Top 10 areas by recorded armed-demonstration events in ${selectedYear}${selectedMonths.size<12?" (partial year)":""}. This groups smaller local area records into broader regions.`,src:source,x:"Area",y:"Recorded events",unit:"",type:"barh",labels:areas.map(item=>item.label),values:areas.map(item=>item.value),stats:false,code:areaCode},
  {t:`Monthly events in ${selectedYear}`,d:`Monthly armed-demonstration event totals in ${selectedYear}. ${selectedMonths.size<12?"This year is partial in the supplied dataset.":"The dataset contains all 12 months for this year."}`,src:source,x:"Month",y:"Recorded events",unit:"",type:"bar",labels:SUDAN_MONTHS.map(month=>month.slice(0,3)),values:SUDAN_MONTHS.map((_,index)=>summary.monthly.get(`${selectedYear}-${String(index+1).padStart(2,"0")}`)||0),stats:false,code:monthCode}
 ];
}

function buildSudanConflictTopics(records,file){
 const eventSummary=aggregateSudanMetric(records,"Events");
 const fatalitySummary=aggregateSudanMetric(records,"Fatalities");
 const years=[...eventSummary.yearly.keys()].sort((a,b)=>a-b);
 const selectedYear=latestCompleteSudanYear(eventSummary);
 const selectedMonths=eventSummary.yearMonths.get(selectedYear);
 const areas=topSudanAreas(records,selectedYear,"Fatalities");
 if(!areas.length)throw new Error(`The Sudan dataset has no ${selectedYear} area-level fatality totals.`);
 const source=sudanDatasetSource(file,records,eventSummary);
 const coverage=sudanCoverageNote(eventSummary);
 const annualCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${file}") as csv_file:
        df = pd.read_csv(csv_file)
annual = df.groupby("Year")[["Events", "Fatalities"]].sum().sort_index()
print(annual)
annual.plot(marker="o", color=["#9d4f4f", "#50717a"])
plt.ylabel("recorded counts")
plt.tight_layout()
plt.show()`);
 const areaCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${file}") as csv_file:
        df = pd.read_csv(csv_file)
df["Year"] = pd.to_numeric(df["Year"])
month_counts = df.groupby("Year")["Month"].nunique()
complete_years = month_counts[month_counts == 12].index
year = int(max(complete_years)) if len(complete_years) else int(month_counts.index.max())
areas = df[df["Year"] == year].groupby("Admin1")["Fatalities"].sum().nlargest(10).sort_values()
print(areas)
areas.plot(kind="barh", color="#9d4f4f")
plt.xlabel("reported fatalities")
plt.tight_layout()
plt.show()`);
 const monthCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${file}") as csv_file:
        df = pd.read_csv(csv_file)
df["Year"] = pd.to_numeric(df["Year"])
month_counts = df.groupby("Year")["Month"].nunique()
complete_years = month_counts[month_counts == 12].index
year = int(max(complete_years)) if len(complete_years) else int(month_counts.index.max())
month_order = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
monthly = df[df["Year"] == year].groupby("Month")["Fatalities"].sum().reindex(month_order, fill_value=0)
print(monthly)
monthly.plot(kind="bar", color="#9d4f4f")
plt.ylabel("reported fatalities")
plt.tight_layout()
plt.show()`);
 return [
  {t:"Events and fatalities by year",d:`Annual event and fatality totals summed from monthly area records. ${coverage}`,src:source,x:"Year",y:"Recorded events",y2:"Reported fatalities",unit:"",type:"line",labels:years.map(String),labelStep:3,values:years.map(year=>eventSummary.yearly.get(year)||0),v2:years.map(year=>fatalitySummary.yearly.get(year)||0),stats:false,code:annualCode},
  {t:`Top areas by fatalities in ${selectedYear}`,d:`Top 10 areas by reported fatalities in ${selectedYear}${selectedMonths.size<12?" (partial year)":""}. The CSV's Admin1 field groups smaller local-area records into broader regions.`,src:source,x:"Area",y:"Reported fatalities",unit:"",type:"barh",labels:areas.map(item=>item.label),values:areas.map(item=>item.value),stats:false,code:areaCode},
  {t:`Monthly fatalities in ${selectedYear}`,d:`Monthly reported fatalities in ${selectedYear}. ${selectedMonths.size<12?"This year is partial in the supplied dataset.":"The dataset contains all 12 months for this year."}`,src:source,x:"Month",y:"Reported fatalities",unit:"",type:"bar",labels:SUDAN_MONTHS.map(month=>month.slice(0,3)),values:SUDAN_MONTHS.map((_,index)=>fatalitySummary.monthly.get(`${selectedYear}-${String(index+1).padStart(2,"0")}`)||0),stats:false,code:monthCode}
 ];
}

async function loadSudanDemonstrations(){
 const records=await fetchZipEntry(sudanArchiveUrl(),SUDAN_DEMONSTRATIONS_FILE);
 requireColumns(records,["Admin1","Month","Year","Events"]);
 return buildSudanDemonstrationTopics(records);
}

async function loadSudanCivilianTargeting(){
 const records=await fetchZipEntry(sudanArchiveUrl(),SUDAN_CIVILIAN_FILE);
 requireColumns(records,["Admin1","Month","Year","Events","Fatalities"]);
 return buildSudanConflictTopics(records,SUDAN_CIVILIAN_FILE);
}

async function loadSudanFood(){
 const records=await fetchZipEntry(sudanArchiveUrl(),SUDAN_FOOD_FILE);
 requireColumns(records,["analysis_id","analysis_date","area_name","window","phase_1","phase_2","phase_3","phase_4","phase_5","phase_3_plus"]);
 const totals=records.filter(record=>String(record.area_name).trim()==="ANALYSIS TOTALS");
 const currentByAnalysis=new Map();
 totals.filter(record=>String(record.window).toLowerCase()==="current").forEach(record=>{
  const current=currentByAnalysis.get(record.analysis_id);
  if(!current||record.analysis_date>current.analysis_date)currentByAnalysis.set(record.analysis_id,record);
 });
 const history=[...currentByAnalysis.values()].sort((a,b)=>a.analysis_date.localeCompare(b.analysis_date));
 if(!history.length)throw new Error("The food-insecurity CSV has no national current-assessment totals.");
 const latest=history[history.length-1];
 const latestCurrent=totals.find(record=>record.analysis_id===latest.analysis_id&&String(record.window).toLowerCase()==="current");
 if(!latestCurrent)throw new Error("The latest food-insecurity assessment has no national current totals.");
 const historyValues=history.map(record=>numberOf(record.phase_3_plus));
 if(historyValues.some(value=>value===null))throw new Error("The food-insecurity totals contain missing phase 3+ values.");
 const phaseValues=SUDAN_PHASE_FIELDS.map(field=>numberOf(latestCurrent[field]));
 if(phaseValues.some(value=>value===null))throw new Error("The latest food-insecurity assessment is missing one or more IPC phase counts.");
 const latestAreas=records.filter(record=>record.analysis_id===latest.analysis_id&&String(record.window).toLowerCase()==="current"&&String(record.area_name).trim()!=="ANALYSIS TOTALS"&&!String(record.area_name).startsWith(" "));
 const topAreas=latestAreas.map(record=>({label:String(record.area_name).trim(),value:numberOf(record.phase_3_plus)}))
  .filter(item=>item.label&&item.value!==null&&item.value>0)
  .sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label))
  .slice(0,10);
 if(!topAreas.length)throw new Error("The latest food-insecurity assessment has no top-level area totals.");
 const source=`User-provided archive (archive (10).zip), ${SUDAN_FOOD_FILE}; latest analysis dated ${latest.analysis_date}; ${records.length.toLocaleString()} rows.`;
 const historyCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${SUDAN_FOOD_FILE}") as csv_file:
        df = pd.read_csv(csv_file)
national = df[df["area_name"] == "ANALYSIS TOTALS"]
current = national[national["window"] == "Current"].sort_values("analysis_date")
history = current.groupby("analysis_date", as_index=False).tail(1)
print(history[["analysis_date", "phase_3_plus"]])
plt.plot(history["analysis_date"], history["phase_3_plus"], marker="o")
plt.ylabel("people in IPC phase 3 or higher")
plt.xticks(rotation=35)
plt.tight_layout()
plt.show()`);
 const phaseCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${SUDAN_FOOD_FILE}") as csv_file:
        df = pd.read_csv(csv_file)
national = df[(df["area_name"] == "ANALYSIS TOTALS") & (df["window"] == "Current")]
latest = national.sort_values("analysis_date").iloc[-1]
phases = latest[["phase_1", "phase_2", "phase_3", "phase_4", "phase_5"]]
print(phases)
phases.plot(kind="barh", color="#9d4f4f")
plt.xlabel("estimated people")
plt.ylabel("IPC phase")
plt.tight_layout()
plt.show()`);
 const areaCode=pythonCode(`
import zipfile
import pandas as pd
import matplotlib.pyplot as plt

with zipfile.ZipFile("archive (10).zip") as archive:
    with archive.open("${SUDAN_FOOD_FILE}") as csv_file:
        df = pd.read_csv(csv_file)
national = df[df["area_name"] == "ANALYSIS TOTALS"]
latest_date = national["analysis_date"].max()
areas = df[(df["analysis_date"] == latest_date) & (df["window"] == "Current")]
areas = areas[areas["area_name"].str.match(r"^\\S") & (areas["area_name"] != "ANALYSIS TOTALS")]
top = areas.nlargest(10, "phase_3_plus").sort_values("phase_3_plus")
print(top[["area_name", "phase_3_plus"]])
plt.barh(top["area_name"], top["phase_3_plus"], color="#9d4f4f")
plt.xlabel("people in IPC phase 3 or higher")
plt.tight_layout()
plt.show()`);
 return [
 {t:"Population by IPC phase",d:"IPC (Integrated Food Security Phase Classification) uses five severity phases: 1: Minimal, 2: Stressed, 3: Crisis, 4: Emergency, and 5: Catastrophe. This chart shows estimated people in each phase in the September 2025 assessment. Phase 3+ combines the phases Crisis, Emergency, and Catastrophe.",src:source,x:"IPC phase",y:"Estimated people",unit:"",type:"barh",labels:["1 Minimal","2 Stressed","3 Crisis","4 Emergency","5 Catastrophe"],values:phaseValues,stats:false,code:phaseCode},
 {t:"National phase 3+ over time",d:"This is the national phase 3+ population in each assessment. Comparison over time, not continuous monthly visualization. Last data was in September 2025. An assessment is a dated IPC (Integrated Food Security Phase Classification) estimate for a stated period; phase 3+ combines the phases Crisis, Emergency, and Catastrophe.",src:source,x:"Assessment date",y:"People in phase 3+",unit:"",type:"line",labels:history.map(record=>record.analysis_date.slice(0,7)),values:historyValues,stats:false,code:historyCode},
  {t:"Areas with most people in phase 3+",d:"Top areas by estimated people in IPC phase 3 or higher in the September 2025 assessment. Shows broad areas, not smaller local areas.",src:source,x:"Area",y:"People in phase 3+",unit:"",type:"barh",labels:topAreas.map(item=>item.label),values:topAreas.map(item=>item.value),stats:false,code:areaCode}
 ];
}

const loaders={stem:loadStem,happy:loadHappiness,poverty:loadPoverty,"gun-violence":loadGunViolence,ice:loadIce,"sudan-food":loadSudanFood,"sudan-demonstrations":loadSudanDemonstrations,"sudan-civilian-targeting":loadSudanCivilianTargeting};
window.loadDatasetTopics=function(id){
 if(!loaders[id])return Promise.reject(new Error(`Unknown dataset category: ${id}.`));
 if(!datasetPromises.has(id)){
  datasetPromises.set(id,loaders[id]().catch(error=>{datasetPromises.delete(id);throw error}));
 }
 return datasetPromises.get(id);
};
