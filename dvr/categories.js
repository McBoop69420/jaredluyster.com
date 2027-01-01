// Which category each channel's videos sit under in the queue, in the order the page shows them.
// A channel not listed here (a pasted link's, say) goes under "Other". A channel added to
// functions/dvr/_lib/live.ts needs a line here too: the tests check.
window.DVR_CATEGORIES = [
  { key: "sports", title: "Sports", channels: [
    "Dan Le Batard Show", "Zaslow Show 2.0", "Pablo Torre Finds Out", "Football America!",
    "Lucy Rohden", "The Stepback with Blake Griffin", "College Football Happy Hour",
    "Jomboy Media", "Secret Base", "Michael MacKelvie", "Katie Nolan", "We Got Ice", "Jack and Zo"] },
  { key: "news", title: "News & stories", channels: [
    "Max Fisher", "Sam Ellis", "Johnny Harris", "Morning Brew", "Good Work",
    "Wendover Productions", "Climate Town", "PBS Terra", "Christophe", "Lume"] },
  { key: "tech", title: "Science & tech", channels: [
    "William Osman", "William Osman 2", "Safety Third", "Technology Connections", "jakkuh",
    "Michael Reeves", "Be Smart", "sn0ren", "Speeed", "DamiLee"] },
  { key: "games", title: "Games", channels: [
    "LoadingReadyRun", "LRRMTG", "LRR Tabletop", "LGR", "Ahoy", "NakeyJakey"] },
  { key: "history", title: "History", channels: [
    "Epic History", "UsefulCharts", "The Present Past", "History Abridged", "Dig."] },
  { key: "tv", title: "TV, movies & comedy", channels: [
    "Taskmaster", "Saturday Night Live", "Star Wars Explained", "The Stupendous Wave",
    "Eddy Burback"] },
];
