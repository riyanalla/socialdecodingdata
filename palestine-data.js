const GAZA_DATA_URL="https://data.techforpalestine.org/api/v2/casualties_daily.json";
const GAZA_SOURCE="Tech for Palestine Gaza daily casualties dataset";
let gazaTopicsPromise;

function valueOf(record){
 if(record.value===undefined||record.value.trim()==="")return null;
 const value=Number(record.value);
 return Number.isFinite(value)?value:null;
}

function monthLabel(month){
 const [year,number]=month.split("-").map(Number);
 return new Intl.DateTimeFormat("en-US",{month:"short",year:"numeric",timeZone:"UTC"})
  .format(new Date(Date.UTC(year,number-1,1)));
}

function dateLabel(date){
 const [year,month,day]=date.split("-").map(Number);
 return new Intl.DateTimeFormat("en-US",{year:"numeric",month:"long",day:"numeric",timeZone:"UTC"})
  .format(new Date(Date.UTC(year,month-1,day)));
}

async function fetchGazaData(){
 let response;
 try{
  response=await fetch(GAZA_DATA_URL);
 }catch{
  await new Promise(resolve=>setTimeout(resolve,750));
  response=await fetch(GAZA_DATA_URL);
 }
 if(!response.ok)throw new Error(`Tech for Palestine returned HTTP ${response.status}.`);
 const records=await response.json();
 if(!Array.isArray(records))throw new Error("The Gaza dataset response is not a list of daily records.");
 return records;
}

function buildTopics(records){
 const gazaRecords=records.flatMap(record=>{
  if(!record.report_date)return [];
  return [
   ["gaza_killed_daily","killed"],
   ["gaza_killed_cum","killed_cum"],
   ["gaza_injured_cum","injured_cum"],
   ["gaza_killed_children_cum","killed_children_cum"],
   ["gaza_killed_women_cum","killed_women_cum"],
   ["gaza_press_killed_cum","press_killed_cum"]
  ].map(([indicator_code,field])=>({
   geography_code:"PS-GZA",
   indicator_code,
   time_period:record.report_date,
   value:record[field]===undefined||record[field]===null?"":String(record[field])
  }));
 });
 if(!gazaRecords.length)throw new Error("The Gaza dataset has no daily records.");
 const dailyDeaths=gazaRecords
  .filter(record=>record.indicator_code==="gaza_killed_daily"&&valueOf(record)!==null)
  .sort((a,b)=>a.time_period.localeCompare(b.time_period));
 if(!dailyDeaths.length)throw new Error("The Gaza dataset has no daily-death records.");

 const monthlyDeaths=new Map();
 for(const record of dailyDeaths){
  const month=record.time_period.slice(0,7);
  monthlyDeaths.set(month,(monthlyDeaths.get(month)||0)+valueOf(record));
 }
 const deathMonths=[...monthlyDeaths.keys()].sort();
 const latestDailyDate=dailyDeaths[dailyDeaths.length-1].time_period;
 const [latestYear,latestMonth,latestDay]=latestDailyDate.split("-").map(Number);
 const daysInMonth=new Date(Date.UTC(latestYear,latestMonth,0)).getUTCDate();
 const partialMonth=latestDay<daysInMonth
  ?` ${latestYear} is partial through ${dateLabel(latestDailyDate)}.`
  :"";

 const pairedByDate=new Map();
 for(const record of gazaRecords){
  if(record.indicator_code!=="gaza_killed_cum"&&record.indicator_code!=="gaza_injured_cum")continue;
  const value=valueOf(record);
  if(value===null)continue;
  const pair=pairedByDate.get(record.time_period)||{};
  if(record.indicator_code==="gaza_killed_cum")pair.deaths=value;
  else pair.injuries=value;
  pairedByDate.set(record.time_period,pair);
 }
 const snapshotsByMonth=new Map();
 for(const [date,pair] of pairedByDate){
  if(pair.deaths===undefined||pair.injuries===undefined)continue;
  const month=date.slice(0,7);
  const current=snapshotsByMonth.get(month);
  if(!current||date>current.date)snapshotsByMonth.set(month,{date,deaths:pair.deaths,injuries:pair.injuries});
 }
 const snapshotMonths=[...snapshotsByMonth.keys()].sort();
 if(!snapshotMonths.length)throw new Error("The Gaza dataset has no dates with both cumulative measures.");

 const groups=[
  {label:"Children",code:"gaza_killed_children_cum"},
  {label:"Women",code:"gaza_killed_women_cum"},
  {label:"Press",code:"gaza_press_killed_cum"}
 ];
 const latestGroups=groups.map(group=>{
  const record=gazaRecords
   .filter(item=>item.indicator_code===group.code&&valueOf(item)!==null)
   .sort((a,b)=>a.time_period.localeCompare(b.time_period))
   .at(-1);
  if(!record)throw new Error(`The Gaza dataset has no records for ${group.label}.`);
  return {...group,date:record.time_period,value:valueOf(record)};
 });

 return [
  {t:"Monthly reported deaths",d:`Daily reported death counts summed by month.${partialMonth}`,src:GAZA_SOURCE,x:"Month",y:"Reported deaths",unit:"",type:"bar",labels:deathMonths.map(monthLabel),labelStep:6,values:deathMonths.map(month=>monthlyDeaths.get(month)),stats:false,
   code:`import pandas as pd
import matplotlib.pyplot as plt

url = "${GAZA_DATA_URL}"
df = pd.read_json(url)
df["report_date"] = pd.to_datetime(df["report_date"])
monthly = df.groupby(df["report_date"].dt.to_period("M"))["killed"].sum().dropna()
print(monthly)

monthly.plot(kind="bar", color="#9d4f4f")
plt.title("Reported deaths by month")
plt.xlabel("month")
plt.ylabel("reported deaths")
plt.tight_layout()
plt.show()`},
  {t:"Deaths and injuries over time",d:"Cumulative totals at the last date in each month when both injuries and deaths are reported. This compares their overall scale and trajectory.",src:GAZA_SOURCE,x:"Month",y:"Cumulative deaths",y2:"Cumulative injuries",unit:"",type:"line",labels:snapshotMonths.map(monthLabel),labelStep:6,values:snapshotMonths.map(month=>snapshotsByMonth.get(month).deaths),v2:snapshotMonths.map(month=>snapshotsByMonth.get(month).injuries),stats:false,
   code:`import pandas as pd
import matplotlib.pyplot as plt

url = "${GAZA_DATA_URL}"
df = pd.read_json(url)
df["report_date"] = pd.to_datetime(df["report_date"])
wide = df.dropna(subset=["killed_cum", "injured_cum"]).set_index("report_date")[["killed_cum", "injured_cum"]]
monthly = wide.groupby(wide.index.to_period("M")).last().sort_index()
print(monthly)

monthly.plot(color=["#9d4f4f", "#50717a"])
plt.title("Cumulative deaths and injuries")
plt.xlabel("month")
plt.ylabel("people")
plt.tight_layout()
plt.show()`},
  {t:"Reported deaths by group",d:`Latest available cumulative counts. It is important to note that the reporting dates differ: ${latestGroups.map(group=>`${group.label}, ${dateLabel(group.date)}`).join("; ")}.`,src:GAZA_SOURCE,x:"Group",y:"Latest reported deaths",unit:"",type:"barh",labels:latestGroups.map(group=>group.label),values:latestGroups.map(group=>group.value),stats:false,
   code:`import pandas as pd
import matplotlib.pyplot as plt

url = "${GAZA_DATA_URL}"
df = pd.read_json(url)
df["report_date"] = pd.to_datetime(df["report_date"])
codes = {
    "Children": "killed_children_cum",
    "Women": "killed_women_cum",
    "Press": "press_killed_cum",
}

latest = pd.Series({
    name: df.dropna(subset=[column]).sort_values("report_date").iloc[-1][column]
    for name, column in codes.items()
})
print(latest)

latest.sort_values().plot(kind="barh", color="#9d4f4f")
plt.title("Latest reported deaths by group")
plt.xlabel("people")
plt.tight_layout()
plt.show()`}
 ];
}

window.loadPalestineTopics=function(){
 if(!gazaTopicsPromise){
  gazaTopicsPromise=fetchGazaData()
   .then(buildTopics)
   .catch(error=>{gazaTopicsPromise=null;throw error});
 }
 return gazaTopicsPromise;
};
