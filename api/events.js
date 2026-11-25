// Gather — live community events aggregator (Vercel serverless function)
// Pulls real, public event feeds server-side and normalizes them into the
// activities schema the front-end uses.
//
// Adapters:
//   tribe  -> "The Events Calendar" WordPress REST API (no auth, public)
//   meetup -> Meetup's public city page (no paid API)
//   eventbrite -> Eventbrite's public city results (no API key)
//   ics    -> Google Calendar / iCal public feeds (.ics)
//   commonground -> Common Ground's public calendar endpoint
//   rss    -> Wild Apricot community calendars
//   cabooze -> Cabooze RHP events HTML (Communion Sundays, shows)
//   firstave -> First Avenue WP event posts (also Fine Line, Turf Club, Entry)
//   opendate -> independent venue calendars powered by OpenDate
//   standing -> fixed recurring community events (Dance Church, etc.)
//   sports -> Minnesota pro + Gophers home games (ESPN public schedule API)
//
// Add a venue/org: drop it in SOURCES with its type. That's the whole job.

// Keep the honest Gather/1.0 token. Claiming to be Chrome without any of the
// headers a real Chrome sends reads as spoofing to Cloudflare bot management —
// measured: Surly 403s the Chrome UA and 200s this one, and no source prefers
// the Chrome UA. Utepils' 403 came from Vercel's IPs, not the UA; the retry in
// fetchWithRetry is what gives it a second chance.
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Gather/1.0";
// The one exception: ESPN's public schedule API 403s the Gather UA and 200s a
// plain browser one (measured 2026-09-27). Used for that source only.
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

// `fallback` = what an unrecognized title at this venue most likely is. Without
// it every unclassifiable row landed in "Social", which made Social 55% of the
// whole feed (Como Zoo animal programs, library classes, park events).
const SOURCES = [
  // --- The Events Calendar (Tribe) REST — confirmed live ---
  { type: "tribe", name: "Surly Brewing Co.", base: "https://surlybrewing.com", lat: 44.9696, lng: -93.2089, addr: "520 Malcolm Ave SE, Minneapolis" },
  { type: "tribe", name: "Modist Brewing", base: "https://modistbrewing.com", lat: 44.9852, lng: -93.2772, addr: "505 N 3rd St, Minneapolis" },
  { type: "tribe", name: "Indeed Brewing", base: "https://indeedbrewing.com", lat: 44.9996, lng: -93.2476, addr: "711 NE 15th Ave, Minneapolis" },
  { type: "tribe", name: "Landmark Center", base: "https://landmarkcenter.org", lat: 44.9462, lng: -93.0969, addr: "75 W 5th St, St Paul", fallback: "Art" },
  { type: "tribe", name: "56 Brewing", base: "https://56brewing.com", lat: 45.0156, lng: -93.2410, addr: "3134 California St NE, Minneapolis" },
  { type: "tribe", name: "Minneapolis Parks", base: "https://www.minneapolisparks.org", lat: 44.9778, lng: -93.2650, addr: "Minneapolis", fallback: "Outdoors" },
  { type: "tribe", name: "Como Zoo & Conservatory", base: "https://comozooconservatory.org", lat: 44.9822, lng: -93.1519, addr: "1225 Estabrook Dr, St Paul", fallback: "Family" },
  { type: "tribe", name: "Summit Brewing", base: "https://www.summitbrewing.com", lat: 44.9160, lng: -93.1360, addr: "910 Montreal Cir, St Paul" },
  { type: "tribe", name: "Utepils Brewing", base: "https://www.utepilsbrewing.com", lat: 44.9790, lng: -93.3080, addr: "225 Thomas Ave N, Minneapolis" },
  { type: "tribe", name: "White Squirrel Bar", base: "https://whitesquirrelbar.com", lat: 44.9270, lng: -93.1250, addr: "974 W 7th St, St Paul", cat: "Music" },
  { type: "tribe", name: "Science Museum of MN", base: "https://www.smm.org", lat: 44.9425, lng: -93.0990, addr: "120 W Kellogg Blvd, St Paul", fallback: "Family" },
  { type: "tribe", name: "Malcolm Yards", base: "https://malcolmyards.market", lat: 44.9797, lng: -93.2130, addr: "501 30th Ave SE, Minneapolis" },
  { type: "tribe", name: "Dakota Jazz Club", base: "https://dakotacooks.com", lat: 44.9727, lng: -93.2760, addr: "1010 Nicollet Mall, Minneapolis", cat: "Music" },
  { type: "tribe", name: "Bell Museum", base: "https://www.bellmuseum.umn.edu", lat: 45.0000, lng: -93.1876, addr: "2088 Larpenteur Ave W, St Paul", fallback: "Family" },
  { type: "tribe", name: "American Swedish Institute", base: "https://asimn.org", lat: 44.9552, lng: -93.2659, addr: "2600 Park Ave, Minneapolis", fallback: "Art" },
  { type: "tribe", name: "DanceMN", base: "https://dancemn.org", lat: 44.9778, lng: -93.2650, addr: "Twin Cities", fallback: "Music" },
  { type: "tribe", name: "Quatrefoil Library", base: "https://qlibrary.org", lat: 44.9482, lng: -93.2575, addr: "1220 E Lake St, Minneapolis", fallback: "Books" },
  // Dropped The Events Calendar for a Mindbody schedule widget (2026-10)
  { type: "mindbody", name: "The Meditation Center", url: "https://brandedweb-next.mindbodyonline.com/components/widgets/schedules/view/78548450e43/schedule", base: "https://themeditationcenter.org/calendar/", lat: 44.9954, lng: -93.2611, addr: "631 University Ave NE, Minneapolis", fallback: "Zen" },
  { type: "tribe", name: "Northern Clay Center", base: "https://northernclaycenter.org", lat: 44.9620, lng: -93.2336, addr: "2424 E Franklin Ave, Minneapolis", fallback: "Art" },
  { type: "tribe", name: "Minnesota Museum of American Art", base: "https://mmaa.org", lat: 44.9487, lng: -93.0895, addr: "350 Robert St N, St Paul", fallback: "Art" },
  // NE brewery with regular trivia / social nights (confirmed tribe feed)
  { type: "jsonld", name: "Wooden Hill Brewing", url: "https://woodenhillbrewing.com/events/", lat: 44.8653, lng: -93.3748, addr: "7421 Bush Lake Rd, Edina", cat: "Games" },
  { type: "tribe", name: "Friends of St Paul Library", base: "https://www.thefriends.org", lat: 44.9445, lng: -93.0977, addr: "St Paul", fallback: "Books" },
  // mostly online family + peer classes; every row is a support listing
  // Church-run weekly groups (13-week sessions you can join any week) + one-off workshops
  { type: "churchfinder", name: "GriefShare", url: "https://find.griefshare.org/find?address=Minneapolis%2C+MN", support: "Grief", group: "GriefShare grief support group", desc: "Church-run grief support group (Christian), meets weekly through the session. Check the page for the street address." },
  { type: "churchfinder", name: "DivorceCare", url: "https://find.divorcecare.org/find?address=Minneapolis%2C+MN", support: "Divorce", group: "DivorceCare divorce & separation support group", desc: "Church-run support group (Christian) for separation and divorce, meets weekly through the session. Check the page for the street address." },
  { type: "tribe", name: "NAMI Minnesota", base: "https://namimn.org", lat: 44.9778, lng: -93.2650, addr: "Online or call NAMI Minnesota", fallback: "Zen", support: "Mental health", skipCats: /advocacy|training/i,
    skipTitle: /for professionals|agricultural|candidate forum|presenter training/i, metroZips: true },
  // peer-run "All Recovery" meetings (any path, any substance) + naloxone trainings
  // DBSA's national peer-run online groups (HeyPeers lists the next ~11 sessions)
  { type: "heypeers", name: "DBSA", url: "https://heypeers.com/organizations/8/scheduled_meetings", support: "Mental health",
    types: ["Depression", "Bipolar", "Peer support"], lat: 44.9778, lng: -93.2650, addr: "Online (DBSA)", fallback: "Zen" },
  { type: "tribe", name: "Minnesota Recovery Connection", base: "https://minnesotarecovery.org", lat: 44.9480, lng: -93.1660, addr: "Online or call Minnesota Recovery Connection", fallback: "Zen", support: "Recovery", metroZips: true },
  { type: "tribe", name: "Loppet Foundation", base: "https://www.loppet.org", lat: 44.9880, lng: -93.3230, addr: "1221 Theodore Wirth Pkwy, Minneapolis", fallback: "Outdoors" },

  // --- UMN public calendar (LiveWhale JSON) — lectures, arboretum, concerts ---
  { type: "livewhale", name: "UMN Events", url: "https://events.tc.umn.edu/live/json/events/max/300", lat: 44.9740, lng: -93.2277, addr: "Minneapolis", fallback: "Learn" },

  // --- Squarespace event collections (?format=json) — confirmed live ---
  { type: "squarespace", name: "Bad Weather Brewing", base: "https://www.badweatherbrewery.com/events", lat: 44.9276, lng: -93.1310, addr: "1505 7th St W, St Paul" },
  { type: "squarespace", name: "Lake Monster Brewing", base: "https://www.lakemonsterbrewing.com/events", lat: 44.9636, lng: -93.1880, addr: "550 Vandalia St, St Paul" },
  { type: "squarespace", name: "Arbeiter Brewing", base: "https://www.arbeiterbrewing.com/events", lat: 44.9487, lng: -93.2310, addr: "3038 Minnehaha Ave, Minneapolis" },
  { type: "squarespace", name: "Pryes Brewing", base: "https://www.pryesbrewing.com/events", lat: 44.9920, lng: -93.2790, addr: "1401 West River Rd N, Minneapolis" },
  { type: "squarespace", name: "Bryant Lake Bowl Theater", base: "https://www.bryantlakebowl.com/theater", lat: 44.9482, lng: -93.2982, addr: "810 W Lake St, Minneapolis", cat: "Music", fallback: "Music" },
  { type: "squarespace", name: "The Cedar", base: "https://www.thecedar.org/events", lat: 44.9689, lng: -93.2470, addr: "416 Cedar Ave S, Minneapolis", cat: "Music" },
  { type: "squarespace", name: "Berlin", base: "https://www.berlinmpls.com/calendar", lat: 44.9822, lng: -93.2717, addr: "204 N 1st St, Minneapolis", cat: "Music" },
  { type: "squarespace", name: "Minneapolis Arts & Culture", base: "https://mplsartsandculture.org/events-2026", lat: 44.9778, lng: -93.2650, addr: "Minneapolis", fallback: "Art" },
  { type: "squarespace", name: "Germanic-American Institute", base: "https://www.gaimn.org/events", lat: 44.9419, lng: -93.1111, addr: "301 Summit Ave, St Paul", fallback: "Language" },
  { type: "squarespace", name: "Norway House", base: "https://www.norwayhouse.org/event-calendar", lat: 44.9624, lng: -93.2606, addr: "913 E Franklin Ave, Minneapolis", fallback: "Art" },
  { type: "squarespace", name: "Alliance Francaise MSP", base: "https://www.afmsp.org/events", lat: 44.9768, lng: -93.2923, addr: "227 Colfax Ave N, Minneapolis", fallback: "Language" },
  { type: "squarespace", name: "Stand With Ukraine MN", base: "https://www.standwithukrainemn.com/events", lat: 44.9880, lng: -93.2569, addr: "301 Main St NE, Minneapolis", fallback: "Social" },
  { type: "squarespace", name: "Minnesota Center for Book Arts", base: "https://mnbookarts.org/events", lat: 44.9751, lng: -93.2517, addr: "1011 Washington Ave S, Minneapolis", fallback: "Art" },

  // --- Small independent/community calendars not indexed well elsewhere ---
  { type: "rss", name: "Twin Cities Maker", cat: "Art", url: "https://wa.tcmaker.org/widget/Calendar/RSS", loc: "Twin Cities Maker / Hack Factory", lat: 44.9551, lng: -93.2260, addr: "3119 E 26th St, Minneapolis", fallback: "Art" },
  { type: "opendate", name: "The Hook and Ladder", url: "https://r.jina.ai/http://thehookmpls.com/events/", loc: "The Hook and Ladder", lat: 44.9480, lng: -93.2344, addr: "3010 Minnehaha Ave, Minneapolis", fallback: "Music" },

  // Meditation centers publish their own calendars but rarely reach city roundups.
  { type: "commonground", name: "Common Ground Meditation", url: "https://commongroundmeditation.org/api/calendar/events?venue=cityCenter&limit=100&offset=0", base: "https://commongroundmeditation.org/calendar?venue=cityCenter", loc: "Common Ground Meditation Center", lat: 44.9558, lng: -93.2329, addr: "2700 E 26th St, Minneapolis", cat: "Zen" },
  { type: "ics", name: "Clouds in Water Zen Center", url: "https://calendar.google.com/calendar/ical/cloudsinwater.org_jaj9mpkgi0k7mif65vparvgrgc%40group.calendar.google.com/public/basic.ics", base: "https://www.cloudsinwater.org/events-1", loc: "Clouds in Water Zen Center", lat: 44.9547, lng: -93.1136, addr: "445 Farrington St, St Paul", fallback: "Zen" },
  { type: "ics", name: "Minnesota Zen Meditation Center", url: "https://calendar.google.com/calendar/ical/info.mnzencenter.org%40gmail.com/public/basic.ics", base: "https://www.mnzencenter.org/calendar.html", loc: "Minnesota Zen Meditation Center", lat: 44.9430, lng: -93.3060, addr: "3343 E Bde Maka Ska Blvd, Minneapolis", fallback: "Zen", fmt: "hybrid" },
  { type: "ics", name: "Dharma Field Zen Center", url: "https://calendar.google.com/calendar/ical/6lduu2s3udjg3qdm31a0ospudk%40group.calendar.google.com/public/basic.ics", base: "https://www.dharmafield.org/google-calendar.html", loc: "Dharma Field Zen Center", lat: 44.9132, lng: -93.3197, addr: "3118 W 49th St, Minneapolis", fallback: "Zen" },

  // --- Nightlife / dance / concerts ---
  { type: "cabooze", name: "The Cabooze", url: "https://cabooze.com/events/", lat: 44.9628, lng: -93.2465, addr: "913 Cedar Ave S, Minneapolis", cat: "Music" },
  { type: "firstave", name: "First Avenue + sister venues", listUrl: "https://first-avenue.com/shows/", cat: "Music" },
  { type: "sports", name: "Pro & college home games", url: "https://site.api.espn.com/", cat: "Sports" },
  { type: "eventbrite", name: "Can Can Wonderland", url: "https://www.eventbrite.com/d/mn--saint-paul/can-can-wonderland/", venueMatch: "can can wonderland", loc: "Can Can Wonderland", base: "https://www.cancanwonderland.com/entertainment", lat: 44.9538, lng: -93.1839, addr: "755 Prior Ave N, St Paul" },

  // Standing community hangouts (published schedules, no JSON API)
  {
    type: "standing",
    name: "Dance Church Mpls",
    title: "Dance Church",
    rule: "sundaysExceptFirst",
    time: "11:00",
    dur: 120,
    loc: "Tapestry Folkdance Center",
    addr: "3748 Minnehaha Ave, Minneapolis",
    lat: 44.9347,
    lng: -93.2246,
    cat: "Music",
    types: ["Dance", "All ages", "DJ"],
    url: "https://www.dancechurch.net/",
    desc: "DJ dance party every Sunday except the first Sunday of the month. 11am–1pm at Tapestry Folkdance Center.",
  },

  // --- Civic: city council, hearings, budget meetings (St Paul first) ---
  { type: "legistar", name: "St. Paul City Council & boards", client: "stpaul", cat: "Civic",
    url: "https://stpaul.legistar.com/Calendar.aspx", loc: "St. Paul City Hall", addr: "15 W Kellogg Blvd, St Paul", lat: 44.9443, lng: -93.0937 },
  { type: "civicstatic", name: "Budget & tax hearings", cat: "Civic" },
  // St. Paul district councils whose calendars have a feed (the rest are linked in the page)
  { type: "squarespace", civic: true, cat: "Civic", name: "Dayton's Bluff Community Council", base: "https://www.daytonsbluff.org/events", lat: 44.9566, lng: -93.0572, addr: "Dayton's Bluff, St Paul" },
  { type: "squarespace", civic: true, cat: "Civic", name: "Greater East Side Community Council", base: "https://greatereastside.org/events", lat: 44.9770, lng: -93.0235, addr: "1365 Prosperity Ave, St Paul" },
  { type: "squarespace", civic: true, cat: "Civic", name: "Summit Hill Association", base: "https://www.summithillassociation.org/calendar", lat: 44.9400, lng: -93.1400, addr: "Summit Hill, St Paul" },
  { type: "tribe", civic: true, cat: "Civic", name: "Macalester-Groveland Community Council", base: "https://macgrove.org", lat: 44.9400, lng: -93.1700, addr: "Macalester-Groveland, St Paul" },

  // --- Library systems (BiblioCommons JSON) ---
  { type: "biblio", name: "St Paul Library", lib: "sppl", addr: "St Paul", fallback: "Learn" },
  { type: "biblio", name: "Hennepin Co. Library", lib: "hclib", addr: "Minneapolis", fallback: "Learn" },
  { type: "biblio", name: "Ramsey Co. Library", lib: "rclreads", addr: "Ramsey County", fallback: "Learn" },

  // --- Discovery: general city scrapes ---
  { type: "meetup", name: "Meetup", url: "https://www.meetup.com/find/us--mn--minneapolis/?eventType=inPerson&source=EVENTS" },
  { type: "meetup", name: "Meetup St Paul", url: "https://www.meetup.com/find/us--mn--saint-paul/?eventType=inPerson&source=EVENTS" },
  // Keyword Meetup hunts — board games, trivia, dance, social (your scene)
  { type: "meetup", name: "Meetup Board Games", url: "https://www.meetup.com/find/?keywords=board%20games&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Games" },
  { type: "meetup", name: "Meetup Trivia", url: "https://www.meetup.com/find/?keywords=trivia&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Games" },
  { type: "meetup", name: "Meetup Dance", url: "https://www.meetup.com/find/?keywords=dance&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Music" },
  { type: "meetup", name: "Meetup Social", url: "https://www.meetup.com/find/?keywords=social&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Social" },
  { type: "meetup", name: "Meetup Language", url: "https://www.meetup.com/find/?keywords=language%20exchange&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Language" },
  { type: "meetup", name: "Meetup Hiking", url: "https://www.meetup.com/find/?keywords=hiking&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Outdoors" },
  { type: "meetup", name: "Meetup Comedy", url: "https://www.meetup.com/find/?keywords=comedy&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Music" },
  { type: "meetup", name: "Meetup D&D", url: "https://www.meetup.com/find/?keywords=dungeons%20dragons&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Games" },
  { type: "meetup", name: "Meetup Running", url: "https://www.meetup.com/find/?keywords=running&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Fitness" },
  { type: "meetup", name: "Meetup Book Clubs", url: "https://www.meetup.com/find/?keywords=book%20club&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Books" },
  // Keywords picked by measured yield of events the rest of the feed misses —
  // "tech"/"networking" scored high too but are mostly bootcamps and sales mixers.
  { type: "meetup", name: "Meetup Meditation", url: "https://www.meetup.com/find/?keywords=meditation&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Zen" },
  { type: "meetup", name: "Meetup Yoga", url: "https://www.meetup.com/find/?keywords=yoga&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Fitness" },
  { type: "meetup", name: "Meetup Volunteer", url: "https://www.meetup.com/find/?keywords=volunteer&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Volunteer" },
  { type: "meetup", name: "Meetup Live Music", url: "https://www.meetup.com/find/?keywords=live%20music&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Music" },
  { type: "meetup", name: "Meetup Crafts", url: "https://www.meetup.com/find/?keywords=crafts&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Art" },
  { type: "meetup", name: "Meetup Writing", url: "https://www.meetup.com/find/?keywords=writing&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Books" },
  { type: "meetup", name: "Meetup Pickleball", url: "https://www.meetup.com/find/?keywords=pickleball&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Fitness" },
  // Active board-game groups (weekly brewery / shop nights around the metro)
  // Business & local founders (cat Business keeps "networking" from being dropped as junk)
  { type: "eventbrite", name: "Eventbrite Business St Paul", url: "https://www.eventbrite.com/d/mn--saint-paul/business--events--this-week/", cat: "Business" },
  { type: "eventbrite", name: "Eventbrite Business Mpls", url: "https://www.eventbrite.com/d/mn--minneapolis/business--events--this-week/", cat: "Business" },
  // Picked for the owner (2026-11-24): fantasy reader, Bitcoin + Rand, AI and vibe
  // coding, retro games and modding, chess, making friends in St. Paul.
  { type: "meetup", name: "Meetup Fantasy & Sci-Fi", url: "https://www.meetup.com/find/?keywords=fantasy%20sci-fi&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", cat: "Books" },
  { type: "meetup", name: "Meetup AI", url: "https://www.meetup.com/find/?keywords=artificial%20intelligence&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Learn" },
  { type: "meetup", name: "Meetup Coding", url: "https://www.meetup.com/find/?keywords=coding&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Learn" },
  { type: "meetup", name: "Meetup Game Dev", url: "https://www.meetup.com/find/?keywords=game%20development&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Games" },
  { type: "meetup", name: "Meetup Video Games", url: "https://www.meetup.com/find/?keywords=video%20games&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", cat: "Games" },
  { type: "meetup", name: "Meetup Chess", url: "https://www.meetup.com/find/?keywords=chess&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", cat: "Games" },
  { type: "meetup", name: "Meetup Philosophy", url: "https://www.meetup.com/find/?keywords=philosophy&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Learn" },
  { type: "meetup", name: "Meetup Make Friends", url: "https://www.meetup.com/find/?keywords=make%20friends&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", cat: "Social" },
  { type: "meetup", name: "Meetup Startups", url: "https://www.meetup.com/find/?keywords=startup&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Business" },
  { type: "meetup", name: "Meetup Entrepreneurs", url: "https://www.meetup.com/find/?keywords=entrepreneur&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", cat: "Business" },
  { type: "meetup", name: "Meetup Bitcoin", url: "https://www.meetup.com/find/?keywords=bitcoin&location=us--mn--minneapolis&source=EVENTS&eventType=inPerson", cat: "Business" },
  // Civic / neighborhood hangouts
  { type: "meetup", name: "Meetup Civic", url: "https://www.meetup.com/find/?keywords=civic%20engagement&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", fallback: "Social" },
  { type: "meetup", name: "Meetup Neighborhood", url: "https://www.meetup.com/find/?keywords=neighborhood&location=us--mn--saint-paul&source=EVENTS&eventType=inPerson", cat: "Social" },
  { type: "meetup", name: "MN Board Games group", url: "https://www.meetup.com/minnesota-board-game-get-together/events/", cat: "Games" },

  { type: "eventbrite", name: "Eventbrite", url: "https://www.eventbrite.com/d/mn--minneapolis/events--today/" },
  { type: "eventbrite", name: "Eventbrite (page 2)", url: "https://www.eventbrite.com/d/mn--minneapolis/events--today/?page=2" },
  { type: "eventbrite", name: "Eventbrite St Paul", url: "https://www.eventbrite.com/d/mn--saint-paul/events--this-week/" },
  // Topic pages — more music/nightlife/hobby signal than generic "today"
  { type: "eventbrite", name: "Eventbrite Music", url: "https://www.eventbrite.com/d/mn--minneapolis/music--events--this-week/", cat: "Music" },
  { type: "eventbrite", name: "Eventbrite Nightlife", url: "https://www.eventbrite.com/d/mn--minneapolis/nightlife--events--this-week/", cat: "Music" },
  { type: "eventbrite", name: "Eventbrite Hobbies", url: "https://www.eventbrite.com/d/mn--minneapolis/hobbies--events--this-week/", cat: "Games" },
  { type: "eventbrite", name: "Eventbrite Food & Drink", url: "https://www.eventbrite.com/d/mn--minneapolis/food-and-drink--events--this-week/", cat: "Food" },
  { type: "eventbrite", name: "Eventbrite Music St Paul", url: "https://www.eventbrite.com/d/mn--saint-paul/music--events--this-week/", cat: "Music" },
  { type: "eventbrite", name: "Eventbrite Comedy", url: "https://www.eventbrite.com/d/mn--minneapolis/comedy--events--this-week/", cat: "Music" },
  { type: "eventbrite", name: "Eventbrite Arts", url: "https://www.eventbrite.com/d/mn--minneapolis/arts--events--this-week/", cat: "Art" },
  { type: "eventbrite", name: "Eventbrite Film", url: "https://www.eventbrite.com/d/mn--minneapolis/film-and-media--events--this-week/", cat: "Art" },
  { type: "eventbrite", name: "Eventbrite Fitness", url: "https://www.eventbrite.com/d/mn--minneapolis/sports-and-fitness--events--this-week/", cat: "Fitness" },
  { type: "eventbrite", name: "Eventbrite Community", url: "https://www.eventbrite.com/d/mn--minneapolis/community--events--this-week/", cat: "Social" },
  { type: "eventbrite", name: "Eventbrite Government", url: "https://www.eventbrite.com/d/mn--saint-paul/government--events--this-week/", cat: "Civic" },
  { type: "eventbrite", name: "Eventbrite Charity", url: "https://www.eventbrite.com/d/mn--minneapolis/charity-and-causes--events--this-week/", cat: "Volunteer" },
  // support-group searches: only rows the support tagger recognises are kept
  { type: "eventbrite", name: "Eventbrite Support Groups", url: "https://www.eventbrite.com/d/mn--minneapolis/support-group/", supportOnly: true },
  { type: "eventbrite", name: "Eventbrite Caregiver Support", url: "https://www.eventbrite.com/d/mn--minneapolis/caregiver-support/", supportOnly: true },
  { type: "eventbrite", name: "Eventbrite Recovery", url: "https://www.eventbrite.com/d/mn--minneapolis/recovery/", supportOnly: true },
  { type: "eventbrite", name: "Eventbrite Health", url: "https://www.eventbrite.com/d/mn--minneapolis/health--events--this-week/", cat: "Fitness" },
  // No "this-weekend" pages: probed, they return the same rows as the today /
  // this-week pages above, and every extra request to this host is what pushes
  // it into rate-limiting the whole batch with 429s.
];

// skip taproom logistics / non-activity filler that some venues publish as "events"
function isNoise(title) {
  const t = title || "";
  // Do NOT treat "Open Mic" / "Open Studio" as hours — only pure open/closed logistics.
  if (/^(closed|now open|patio|taproom|kitchen|we'?re open)\b|^open\s*$|^open\s+at\b|food truck|truck:|curbside|to[- ]go|growler|lean six sigma|project management techniques training|certification training/i.test(t)) return true;
  // civic process, not something to go do
  if (/\b(open house|board meeting|committee meeting|public hearing|advisory committee|commissioners|city council|budget meeting|listening session)\b/i.test(t)) return true;
  // A standing drink special ("A Modist Happy Hour", "Happy Hour: $5 before 6")
  // is a price, not a plan — but a happy hour with a billed act is a real show
  // ("The Current Happy Hour w/ Girl Tones"), so keep anything naming a guest.
  if (/happy hour/i.test(t) && !/\bw\/|\bwith\b|\bfeat\.?\b|featuring|presents/i.test(t)) return true;
  // Eventbrite is full of multi-day corporate cert bootcamps — not a Twin Cities night out
  if (/\b(salesforce|compTIA|aws certified|azure admin|pmp exam|scrum master|six sigma|docker|kubernetes|professional skills bootcamp|sql for healthcare|certification (?:training|course|bootcamp)|admin certification)\b/i.test(t)) return true;
  if (/\b(certified scrum|scrummaster|scrum product owner|\bcspo\b|\bcsm\b)\b/i.test(t)) return true;
  // "2 Days Certified … Training", "1 Day Workshop in Minneapolis"
  if (/\b\d+\s*days?\s+(?:certified|certification|training|workshop|course|bootcamp)\b/i.test(t)) return true;
  if (/\b\d+\s*day\s+(?:workshop|training|bootcamp|course)\b/i.test(t)) return true;
  // multi-week fundraisers / "July 1–31" campaigns published as midnight events
  if (/\b(domestic abuse project|fundrais(?:e|ing)\s+month|month[- ]long)\b/i.test(t)) return true;
  // Services and promos, not outings: library tech-help appointments (5 of
  // them a day), "School Night Savings", shop office hours, pantry sign-ups.
  if (/tech help|computer help|device help|by appointment|\bsavings\b|\bcoupons?\b|\b(daily|drink|food|lunch) specials?\b|office hours|\bcleaning\b/i.test(t)) return true;
  if (/\bfood pantry\b|pantry registration/i.test(t) && !/volunteer/i.test(t)) return true;
  // Called off or full, but the title is all that says so ("… - CANCELLED",
  // "(Closed) Table 10") — the card would send someone to nothing.
  if (/\b(cancell?ed|postponed)\b|\(closed\)|[-–—:]\s*closed\b|\bclosed for\b/i.test(t)) return true;
  return false;
}

// Real listings that still aren't a thing to go do (found in the 2026-10-19
// feed): library service hours, member logistics, students-only campus
// errands, casting calls, out-of-state trips, and Eventbrite SEO spam.
const JUNK = [
  // services and help desks
  /\b(career services|job (?:club|search assistance)|employer of the day|homework (?:help|center)|community resource advocates?|early voting|voter registration|drop-in (?:computer lab|business consultations?|health and vaccine clinic)|business consultations?|small business support|public health in public places|immunization clinic|vaccine clinic|lactation lounge|community health services|library community hours|tax (?:help|prep(?:aration)?)|legal clinic|mobile market|foodmobile)\b/i,
  // member logistics and notices
  /\b((?<!sexual )orientation|check[- ]?out training|maintenance night|budget (?:approval )?meeting|monthly meeting|staff meeting|applications? (?:are )?open|open for registration|registration (?:is )?open|bisqueware|zendo in use|practice period ends|please disregard|free shuttle|teacher tuesdays|shred day|birth center tour|audience sign[- ]?up|class of (?:19|20)\d\d)\b/i,
  /^suspended\b|^full\s*[-–—]|\btbd\b.*\bbreak\b|seeks .*\b(?:extras?|roles|actors)\b|\bdealer\b.*\btraining\b|barista training/i,
  // students-only campus errands
  /\b(admissions|undergraduate research|urop|zotero|preparing to publish|data snack|study (?:day|break|skills)|snack & study|writing lab)\b|^paws\s*[-–—(]|paws (?:study break|new location)/i,
  // members-only tool sign-offs, chores, hours and drink specials
  /\(ad hoc\)|\bbasic training\b|quarterly cleanup|closing at \d|featured beer|\$\d+ (?:per )?pints?\b|info(?:rmation)? session|\bsymposium\b|game day specials|business networking|\(BNI\)/i,
  // trips somewhere else, not a night out here
  /\b(moab|zion|bryce|smoky mountains?|grand canyon|yellowstone|glamping)\b/i,
  // events in other cities that a metro venue lists
  /\b(rochester|duluth|mankato|st\.? cloud|st\.? croix falls|eau claire)\b/i,
  // spam and sales pitches
  /strip clubs?|strippers?\b|male revue|psychic fair|psychic readings?|soul adventure seminar|secrets of spiritual healing|fabletics/i,
  // Eventbrite ads: exam-prep and manager courses, deal-flow "networking", and
  // self-guided phone-app city hunts listed for every day of the year
  /\bexam prep\b|certification\b.*\b(?:bootcamp|exam)\b|\b(?:pmp|capm|six sigma|scrum master)\b|masterclass for (?:new )?managers|leadership excellence|real estate invest|property deals?|passive income|\bforex\b|financial freedom|\b(?:minneapolis|saint paul|st\.? paul)\b.*scavenger hunt|mystery quest|adventure quest|let.?s roam/i,
];
function isJunk(title, biz) {
  let t = title || "";
  // Business rows only lose their "networking"/"info session" junk hit; the
  // spam and exam-prep rules still apply.
  if (biz) { if (BIZ_SPAM.test(t)) return true; t = t.replace(/business networking|\(BNI\)|info(?:rmation)? session/gi, "meetup"); }
  return JUNK.some((re) => re.test(t));
}

// Support groups that venue and library calendars mix in with concerts. The
// page moves these to Support meetings, where someone looking for them is.
const SUPPORT_KINDS = [
  [/\b(grief|griev|bereave|loss of a loved|widow)/i, "Grief"],
  [/\b(twelve steps|12[- ]?steps?|sobriety|sober support|recovery (?:meeting|group|circle|resource)|naloxone|narcan|substance use)\b/i, "Recovery"],
  [/\b(depression|anxiety|bipolar|ocd|ptsd|trauma)\b.*\b(group|support|circle)\b|\bmental health (?:professional|support|in the community)\b|\bnami\b|\bpeer (?:support|network)\b/i, "Mental health"],
  [/\b(caregiver|dementia|alzheimer|stroke|cancer|parkinson|chronic (?:pain|illness))\b.*\b(support|alone|group|klatch)/i, "Health"],
  [/\b(care partners|spinal cord injury|brain injury)\b.*\b(support|peer|group)\b/i, "Health"],
  [/\bsupport group\b|\bsurvivors? (?:support|group)\b/i, "Support group"],
];
function supportKind(title) {
  const hit = SUPPORT_KINDS.find(([re]) => re.test(title || ""));
  return hit ? hit[1] : null;
}

function isUnavailableTitle(title) {
  // "❗SOLD OUT❗ Bill Callahan" — skip leading emoji/punctuation before the word
  return /^[^\p{L}\p{N}]*(?:canceled|cancelled|sold out)\b/iu.test(title || "");
}

// Venue categories that mean "this row is logistics, not an event". Only drops a
// row when EVERY category is filler — 56 Brewing publishes its food-truck
// schedule as ~50 events/month, but a fest tagged [Food Truck, Live Music] stays.
// Deliberately excludes "taproom"/"patio": Modist files real events (MNUFC watch
// party, comedy nights) under Taproom Event, and isNoise already catches the
// happy-hour/"open at 10:30" filler by title.
const FILLER_CATS = /^\s*(food truck|public meeting|kitchen|hours$|open hours)/i;
function isFillerOnly(catNames) {
  const c = (catNames || []).filter(Boolean);
  return c.length > 0 && c.every((n) => FILLER_CATS.test(n));
}

// Map a title (+ the venue's own category names) to one of the app's activity
// types. Returns null when nothing matches so the caller can fall back to the
// venue's `fallback` instead of dumping everything into "Social".
// Public meetings and hearings. Kept narrow on purpose: "council" alone also
// means a youth council or a book-club "council of readers".
// Local founders, small-business and money events. Kept out of the JUNK list on
// purpose: "business networking" there is mostly deal-flow ads, but a startup
// meetup or a chamber after-hours is exactly what this category is for.
const BIZ_RE = /\b(start-?ups?|entrepreneur\w*|founders?|small business(?:es)?|business owners?|business (?:networking|after hours|mixer)|pitch (?:night|competition|event)|1 million cups|angel invest\w*|venture capital|bitcoin|chamber of commerce|freelanc\w*|side hustle|sbdc|co-?working|product (?:meetup|managers?)|ai (?:meetup|builders)|hackathon)\b/i;
const BIZ_SPAM = /\b(real estate invest\w*|property deals?|passive income|forex|financial freedom|exam prep|certification|six sigma|scrum master|mlm|network marketing|crypto (?:trading )?signals?|get rich|webinar replay|test drive|free trial|office space|workspace day|day office|co-?working (?:space|for the day)|small business saturday|market\\b|festival|pop-?up|protest|recovery|support group)\b/i;
const CIVIC_RE = /\b(city council|county board|board of commissioners|school board|park board|planning commission|zoning (?:board|committee|hearing)|public hearing|budget hearing|truth in taxation|town hall|community council|district council|neighborhood (?:association|council)|listening session|public comment|city hall|legislative hearing|charter commission|met(?:ropolitan)? council|candidate forum|ward meeting)\b/i;
function classify(text, catNames) {
  const cats = (catNames || []).filter(Boolean).join(" ").toLowerCase();
  // A venue's own taxonomy beats guessing from the title: Surly files concerts
  // under "On Stage @" and Mpls Parks files buckthorn pulls under
  // "Environmental Volunteer Opportunities" — neither is guessable from the name.
  if (cats) {
    if (/trivia|quiz|bingo|game night/.test(cats)) return "Games";
    // plays are filed under "Theatre & Dance"-style names; bare "dance" also
    // matched "guidance" and "attendance" in the blurbs some feeds send here
    if (/theat(?:er|re)\b|\bdrama\b/.test(cats) && !/concert|live music|kid|child|famil|youth|teen|preschool/.test(cats)) return "Art";
    if (/on stage|live music|music in the park|concert|\bdanc/.test(cats)) return "Music";
    if (/volunteer/.test(cats)) return "Volunteer";
    if (/storytime|story time|kids|children|family|youth|preschool|toddler/.test(cats)) return "Family";
    if (/movie|film|screening/.test(cats)) return "Art";
  }
  // "Classes & Workshops"-style categories deliberately do NOT short-circuit:
  // libraries file poetry readings and dance-fitness classes under them, and the
  // title is the better signal. Categories still feed the title pass below.
  const t = ((text || "") + " " + cats).toLowerCase();
  const has = (re) => re.test(t);
  if (CIVIC_RE.test(t)) return "Civic";
  if (BIZ_RE.test(t) && !BIZ_SPAM.test(t)) return "Business";
  if (has(/trivia|quiz night|\bbingo\b|board game|tabletop|chess|d&d|dungeons|magic the|euchre|card game|crokinole|jigsaw|puzzl|pinball|arcade|karaoke|game night|clocktower|free pool|pool (?:league|tournament|night)|billiards|\bdarts?\b|cribbage|mah ?jongg?|shuffleboard|skee-?ball|\bkubb\b/)) return "Games";
  // Hands-on craft classes: their blurbs mention "build", "beginners" or
  // "skills" and landed in Fitness or Music.
  if (has(/ceramic|pottery|bookmaking|stained glass|woodwork|woodturn|letterpress|weaving|glassblow|jewelry making|hand-building|wheel throwing|laser (?:engrav|cut)|engraving|3d print/)) return "Art";
  if (has(/music|concert|\bband\b|\bjam\b|\bdj\b|open mic|singer|songwriter|orchestra|jazz|acoustic|hip[- ]?hop|\bpunk\b|\bmetal\b|indie|bluegrass|\bchoir\b|recital|trumpet|organist|symphon|violin|\bcello|pianist|saxophon|honky tonk|\bfest\b|on stage|\blive at\b|\btrio\b|quartet|quintet|\bduo\b|\bvinyl\b|communion|\bedm\b|\btechno\b|house music|dance party|dance church|\brave(?!n|l)|nightclub|live show|comedy|stand[- ]?up/)) return "Music";
  // board games / trivia often land as "Social" without this
  if (has(/trivia|quiz night|\bbingo\b|board game|tabletop|game night|mario kart|canasta|euchre|d&d|dungeons|domino|scrabble/)) return "Games";
  if (has(/meditat|mindful|sound bath|breathwork|yin yoga|restorative|reiki|sangha|zazen|dharma/)) return "Zen";
  if (has(/storytime|story time|toddler|preschool|\bkids?\b|children|\bfamily\b|all ages|\bbabies?\b|\bteens?\b|puppet|face paint|\blego\b|zookeeper|gorilla|polar bear|tiger talk|giraffe|penguin|sea lion|petting|little explorer|sea stories|dinosaur/)) return "Family";
  if (has(/\brun(?:ning|s)?\b|\b(?:5|10)k\b|marathon|fitness|workout|yoga|pilates|volleyball|pickleball|table tennis|ping pong|climb|cycling|bike ride|bike night|\bsports?\b|softball|basketball|\bswim|skate|zumba|\bbarre\b|crossfit/)) return "Fitness";
  if (has(/volunteer|food shelf|fundrais|charity|blood drive|buckthorn|invasive plant|litter pick/)) return "Volunteer";
  if (has(/book club|book circle|book group|book discussion|\bauthor\b|\bread(?:ing|s)?\b|poetry|writers|book sale|lit crawl/)) return "Books";
  if (has(/\barts?\b|craft|paint|pottery|knit|maker|\bdraw|ceramic|\bprint|gallery|exhibit|quilt|\bsew\b|collage|photograph|mural|\bmovie|\bfilm\b|screening/)) return "Art";
  // bare "trail" matched "training" (Salesforce Admin Training → Outdoors). Use trails? word.
  if (has(/hike|\btrails?\b|nature walk|birding|\bbirders?\b|kayak|paddle|canoe|garden|\bpark\b|cleanup|prairie|arboretum|pollinator|\btrek|\bflower|\bbloom|meadow/)) return "Outdoors";
  if (has(/tasting|brunch|\bdinner\b|beer release|cocktail|\bwine\b|farmers market|cooking|\bbake|\bchef\b|barbecue|\bbbq\b|ice cream|pizza night|brewer/)) return "Food";
  if (has(/language|spanish|french|german|conversation table|\bnorsk\b|språk|conversation(?:al)? (?:skills|club|practice|group|circle)|\besl\b|somali|hmong|\basl\b|sign language/)) return "Language";
  if (has(/\bclass\b|workshop|lecture|seminar|\bpanel\b|\btalk\b|\b101\b|intro to|how to|tech help|resume|job fair|info session|\bdemo\b|symposium|colloquium|training/)) return "Learn";
  if (has(/watch party|singles mixer|meet new|networking|happy hour|\bmixer\b|block party|\bsocial\b|meetup/)) return "Social";
  return null;
}

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…",
  rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—",
  middot: "·", bull: "•", deg: "°", trade: "™", reg: "®", copy: "©",
};
// Feeds hand back a grab-bag of entities — the old list-of-replacements missed
// whatever wasn't enumerated, so titles shipped literal "&#8230;" to the UI.
function decode(s) {
  if (!s) return "";
  return String(s)
    .replace(/<(?:br|p|div|li)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => codePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED_ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ").trim();
}
function codePoint(n) {
  if (!Number.isFinite(n) || n < 32 || n > 0x10ffff) return " ";
  try { return String.fromCodePoint(n); } catch { return " "; }
}

function short(s) {
  s = decode(s);
  return s.length > 180 ? s.slice(0, 177) + "…" : s;
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseLocal(s) {
  // "YYYY-MM-DD HH:MM:SS" (venue-local) — keep as wall time, no TZ math
  const m = String(s || "").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  return { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5] };
}

// 26 sources fetch in parallel, so a slow origin gets starved and trips its own
// timeout even when it answers in <1s locally (UMN's 1MB feed did exactly that).
// One retry with a longer budget recovers those instead of showing 0 events.
// Hard wall-clock ceiling per source. The function's maxDuration is 30s, and
// retries multiply: a paged venue could otherwise spend 8 pages x (try + retry)
// and hang the whole response. Whatever a source has by its deadline is what
// ships; the rest of the metro shouldn't wait on one slow origin.
const SOURCE_BUDGET_MS = 21000;
function deadline() {
  const until = Date.now() + SOURCE_BUDGET_MS;
  return { left: () => until - Date.now(), expired: () => Date.now() >= until };
}

// Aggregators host many of our sources each (13 Eventbrite pages, 12 Meetup
// searches). Firing them all at once made that host rate-limit us: 5 of them
// came back empty in production while every one of them answered fine when
// requested a few at a time. Different hosts still run fully in parallel — this
// only queues requests that share an origin. Keep it at 3: Eventbrite starts
// returning 429 for the whole host when pushed harder, and a 429 fails the
// entire batch, not just the extra request.
const HOST_LIMIT = 3;
const hostQueues = new Map();
function hostGate(key, task) {
  const q = hostQueues.get(key) || [];
  // wait for the request HOST_LIMIT slots back, so at most that many run at once
  const wait = q.length >= HOST_LIMIT ? q[q.length - HOST_LIMIT] : Promise.resolve();
  const run = wait.then(task, task);
  q.push(run.catch(() => {}));
  hostQueues.set(key, q);
  return run;
}
function hostKeyFor(src) {
  const u = src.url || src.base;
  try { return new URL(u).host; } catch { return src.type; }
}

async function fetchWithRetry(url, accept, ms, budget, ua = UA) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (budget && budget.expired()) break;
    if (budget) ms = Math.max(2000, Math.min(ms, budget.left()));
    try {
      const r = await fetch(url, {
        headers: {
          "User-Agent": ua,
          Accept: accept,
          "Accept-Language": "en-US,en;q=0.9",
          Referer: new URL(url).origin + "/",
        },
        signal: AbortSignal.timeout(attempt ? ms * 2 : ms),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    } catch (e) {
      last = e;
      // Some sites (Cloudflare) 403 the Gather UA from Vercel's servers but serve
      // a plain browser one — try that once before giving up
      if (/HTTP 403/.test(String(e.message)) && ua === UA) { ua = BROWSER_UA; continue; }
      // a 4xx is a decision, not a hiccup — retrying just burns the time budget
      if (/HTTP 4\d\d/.test(String(e.message))) break;
      if (budget && budget.expired()) break;
    }
  }
  throw last || new Error("source timed out");
}

async function getJSON(url, ms = 10000, budget, ua) {
  return (await fetchWithRetry(url, "application/json", ms, budget, ua)).json();
}

async function getText(url, ms = 10000, budget) {
  return (await fetchWithRetry(url, "text/html,application/xhtml+xml", ms, budget)).text();
}

function dayKey(p) {
  return new Date(p.y, p.mo - 1, p.d).getDay();
}

async function fromTribe(src, startISO, endISO) {
  const budget = deadline();
  // The Events Calendar paginates at 50/page and several venues run 3-12x that
  // in a 45-day window (Como Zoo: 563, Mpls Parks: 282) — a single page was
  // silently dropping 80-90% of real listings.
  //
  // Pages go out concurrently, not one after another. Waiting for page 1 to
  // report total_pages costs a full round-trip before anything else starts, and
  // Como Zoo's endpoint needs ~13s PER PAGE regardless of window size — serial
  // paging there spent the entire budget on page 1. The first wave is
  // speculative (a small venue wastes 2 cheap requests); a second wave only
  // fires when page 1 says there is more and there's still time.
  const MAX_PAGES = 8, WAVE = 3;
  const pageUrl = (n) =>
    `${src.base}/wp-json/tribe/events/v1/events?per_page=50&page=${n}&start_date=${startISO}&end_date=${endISO}`;
  const fetchPages = (from, to) =>
    Promise.allSettled(
      Array.from({ length: to - from + 1 }, (_, i) => getJSON(pageUrl(from + i), 14000, budget))
    );

  const events = [];
  const wave1 = await fetchPages(1, WAVE);
  // page 1 failing is a dead source — report it as down rather than as empty
  if (wave1[0].status === "rejected") throw wave1[0].reason;
  const collect = (results) => {
    for (const r of results) {
      if (r.status === "fulfilled" && Array.isArray(r.value.events)) events.push(...r.value.events);
    }
  };
  collect(wave1);
  const pages = Math.min(MAX_PAGES, wave1[0].value.total_pages || 1);
  if (pages > WAVE && !budget.expired()) collect(await fetchPages(WAVE + 1, pages));
  const out = [];
  for (const e of events) {
    const p = parseLocal(e.start_date);
    if (!p) continue;
    const title = decode(e.title);
    if ((!src.civic && isNoise(title)) || isUnavailableTitle(title)) continue;
    const v = Array.isArray(e.venue) ? (e.venue[0] || {}) : (e.venue || {});
    const lat = parseFloat(v.geo_lat), lng = parseFloat(v.geo_lng);
    const webOnly = /^\s*(online|virtual|zoom)\b/i.test(decode(v.venue || ""));
    const catNames = (e.categories || []).map((c) => decode(c.name)).filter(Boolean);
    if (isFillerOnly(catNames)) continue;
    if (src.skipCats && catNames.some((c) => src.skipCats.test(c))) continue;
    if (src.skipTitle && src.skipTitle.test(title)) continue;
    // statewide calendars give no pins: a Twin Cities ZIP (550xx-555xx) keeps
    // the row, anything else (St Cloud, Virginia, Moorhead) is out of reach
    if (src.metroZips && v.zip && !/^55[0-5]/.test(String(v.zip).trim())) continue;
    out.push({
      cat: src.cat || classify(title, catNames) || src.fallback || "Social",
      name: title,
      day: dayKey(p),
      time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
      dur: 120,
      fmt: e.is_virtual || webOnly ? "online" : "in-person",
      loc: webOnly ? `Online · ${src.name}` : decode(v.venue || src.name),
      addr: webOnly ? "Sign up on the event page for the link" : decode(v.address ? `${v.address}, ${v.city || ""}`.replace(/, $/, "") : src.addr),
      lat: isFinite(lat) ? lat : src.lat,
      lng: isFinite(lng) ? lng : src.lng,
      approx: !(isFinite(lat) && isFinite(lng)) || undefined,
      types: [e.cost ? decode(e.cost) : "", catNames[0] || ""].filter(Boolean).slice(0, 2),
      free: isFreeCost(decode(e.cost)) || undefined,
      price: costPrice(decode(e.cost)),
      desc: short(e.description || "") || undefined,
      url: e.url,
      date: `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
      dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
      source: src.name,
      image: e.image && e.image.url,
      support: src.support,
      live: true,
      verified: true,
    });
  }
  return out;
}

function parseICS(text, src) {
  const out = [];
  const blocks = text.split("BEGIN:VEVENT").slice(1);
  for (const b of blocks) {
    const get = (k) => {
      const m = b.match(new RegExp(`${k}[^:]*:(.*)`));
      return m ? m[1].trim() : "";
    };
    const dt = get("DTSTART");
    const m = dt.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    if (!m) continue;
    let p = { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 12), mi: +(m[5] || 0) };
    // Google mixes local TZID values with UTC values ending in Z. Convert UTC
    // to Chicago wall time or an evening sit can land on the wrong day.
    if (m[4] && /Z$/i.test(dt)) p = chicagoParts(Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi));
    const title = decode(get("SUMMARY"));
    if (!title || isNoise(title) || isUnavailableTitle(title) || /CANCELLED/i.test(get("STATUS"))) continue;
    const desc = decode(get("DESCRIPTION"));
    const loc = decode(get("LOCATION"));
    const hasOnline = /zoom|online/i.test(`${desc} ${loc}`);
    out.push({
      cat: src.cat || classify(title, [get("CATEGORIES")]) || src.fallback || "Social",
      name: title,
      day: dayKey(p),
      time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
      dur: 120,
      fmt: hasOnline ? (src.lat ? "hybrid" : "online") : (src.fmt || "in-person"),
      loc: loc || src.loc || src.name,
      addr: loc || src.addr,
      lat: src.lat, lng: src.lng,
      types: [],
      url: get("URL") || src.base || undefined,
      date: `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
      dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
      source: src.name,
      live: true,
      verified: true,
    });
  }
  return out;
}

async function fromCommonGround(src) {
  const groups = await getJSON(src.url, 12000);
  const out = [];
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const e of group.events || []) {
      const title = decode(e.title || (e.eventTemplate && e.eventTemplate.title));
      if (!title || e.cancelled || e.hidden || isNoise(title) || isUnavailableTitle(title)) continue;
      const p = parseLocal(`${group.date || e.startDate} ${e.startTime || "12:00"}`);
      if (!p) continue;
      const realms = e.realm || (e.eventTemplate && e.eventTemplate.realm) || [];
      const online = realms.includes("online"), inPerson = realms.includes("in-person");
      const end = String(e.endTime || "").split(":").map(Number);
      const start = String(e.startTime || "12:00").split(":").map(Number);
      const dur = end.length === 2 ? Math.max(30, (end[0] * 60 + end[1]) - (start[0] * 60 + start[1])) : 60;
      out.push({
        ...eventRow(src, {
          title,
          p,
          time: e.startTime || "12:00",
          url: src.base,
          types: ["Meditation", "Donation optional"],
          cat: "Zen",
          loc: src.loc,
          addr: src.addr,
          lat: src.lat,
          lng: src.lng,
        }),
        dur,
        fmt: online && inPerson ? "hybrid" : online ? "online" : "in-person",
        free: true,
      });
    }
  }
  return out;
}

// Squarespace stores event start as an absolute epoch (ms). Convert to the
// venue's wall-clock time in America/Chicago so day/time are correct.
function chicagoParts(ms) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  let h = +o.hour; if (h === 24) h = 0;
  return { y: +o.year, mo: +o.month, d: +o.day, h, mi: +o.minute };
}

async function fromSquarespace(src) {
  const budget = deadline();
  const now = new Date();
  const months = [];
  for (let i = 0; i < 3; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months.push(`${String(dt.getMonth() + 1).padStart(2, "0")}-${dt.getFullYear()}`);
  }
  const origin = new URL(src.base).origin;
  const out = [], seen = new Set();
  for (const m of months) {
    let j;
    if (budget.expired()) break;
    try { j = await getJSON(`${src.base}?format=json&month=${m}`, 10000, budget); } catch { continue; }
    const items = [...(j.upcoming || []), ...(j.items || [])];
    for (const e of items) {
      if (!e.startDate) continue;
      const title = decode(e.title);
      if (!title || (!src.civic && isNoise(title)) || isUnavailableTitle(title)) continue;
      const p = chicagoParts(e.startDate);
      const date = `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
      const k = title + "|" + date;
      if (seen.has(k)) continue;
      seen.add(k);
      const loc = e.location || {};
      // Squarespace fills an unset event location with its own New York office
      // (40.72,-74.00) — measured: all 49 Berlin pins sat in Manhattan. Only
      // trust the event's pin when it's actually in the metro.
      let lat = parseFloat(loc.mapLat), lng = parseFloat(loc.mapLng);
      if (!inMetro(lat, lng)) { lat = src.lat; lng = src.lng; }
      const place = `${title} ${loc.addressTitle || ""} ${loc.addressLine1 || ""}`;
      const online = /(?:^|\b)(online|virtual|zoom)(?:\b|$)/i.test(place);
      out.push({
        cat: src.cat || classify(title, [...(e.tags || []), ...(e.categories || [])]) || src.fallback || "Social",
        name: title,
        day: dayKey(p),
        time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
        dur: 120,
        fmt: online ? "online" : "in-person",
        loc: decode(loc.addressTitle || src.name),
        addr: decode([loc.addressLine1, loc.addressLine2].filter(Boolean).join(", ")) || src.addr,
        lat,
        lng,
        types: [],
        desc: short(e.excerpt || "") || undefined,
        url: e.fullUrl ? origin + e.fullUrl : src.base,
        image: e.assetUrl || undefined,
        date,
        dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
        source: src.name,
        live: true,
        verified: true,
      });
    }
  }
  return out;
}

// Wild Apricot exposes small clubs and maker spaces as standard RSS. Its
// pubDate is the event start (not the post date), including the start time.
async function fromRSS(src) {
  const xml = await getText(src.url);
  const out = [];
  for (const item of xml.split(/<item>/i).slice(1)) {
    const field = (name) => {
      const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
      return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() : "";
    };
    const ms = Date.parse(field("pubDate"));
    if (!Number.isFinite(ms)) continue;
    let title = decode(decode(field("title")))
      .replace(/\s*\([A-Za-z]{3},?\s+[A-Za-z]+\s+\d{1,2},\s+\d{4}\)\s*$/, "")
      .trim();
    if (!title || isUnavailableTitle(title) || /\breserved\b/i.test(title)) continue;
    const p = chicagoParts(ms);
    out.push(eventRow(src, {
      title,
      p,
      time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
      url: decode(field("link")) || src.url,
      types: [],
      desc: short(decode(field("description"))),
      cat: src.cat || classify(title, [decode(field("description"))]) || src.fallback,
    }));
  }
  return out;
}

// OpenDate event cards are serialized into the venue's Astro HTML. Reading
// those cards keeps the link, exact local time, stage and poster without a key.
async function fromOpenDate(src) {
  const html = (await getText(src.url)).replace(/&quot;/g, '"');
  const re = /"venuePermalink":\[0,"([^"]+)"\],"title":\[0,"([^"]+)"\],"date":\[0,"([^"]+)"\],"time":\[0,"([^"]*)"\],"image":\[0,"([^"]*)"\][\s\S]{0,400}?"stage":\[0,"([^"]*)"\]/g;
  const out = [], seen = new Set();
  let m;
  while ((m = re.exec(html))) {
    const [url, rawTitle, iso, , image, stage] = m.slice(1);
    const title = decode(rawTitle);
    if (!title || isNoise(title) || isUnavailableTitle(title) || seen.has(url)) continue;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) continue;
    seen.add(url);
    const p = chicagoParts(ms);
    out.push({
      ...eventRow(src, {
        title,
        p,
        time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
        url,
        types: [decode(stage)].filter(Boolean),
      }),
      image: decode(image) || undefined,
    });
  }
  if (out.length) return out;

  // Some OpenDate venues put Cloudflare in front of their custom domain.
  // The reader returns one Markdown line per official event; use the official
  // URL slug for the date (the rendered label can shift evening shows to UTC).
  const monthNo = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
  for (const line of html.split("\n")) {
    const link = line.match(/\]\((https?:\/\/thehookmpls\.com\/shows\/[^)]+)\)\s*$/i);
    const titleM = line.match(/!\[Image \d+:\s*([^\]]+)\]/i);
    const imageM = line.match(/!\[Image \d+:[^\]]+\]\((https:\/\/s3[^)]+)\)/i);
    const timeM = line.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s+Details\]/i);
    if (!link || !titleM || !timeM) continue;
    const dateM = link[1].match(/-(january|february|march|april|may|june|july|august|september|october|november|december)-(\d{1,2})-(\d{4})-\d+$/i);
    if (!dateM) continue;
    const title = decode(titleM[1]);
    if (!title || /private event/i.test(title) || isUnavailableTitle(title)) continue;
    const time = parseShowClock(timeM[1]);
    const [h, mi] = time.split(":").map(Number);
    const p = { y: +dateM[3], mo: monthNo[dateM[1].toLowerCase()], d: +dateM[2], h, mi };
    out.push({
      ...eventRow(src, { title, p, time, url: link[1], types: [] }),
      image: imageM ? imageM[1] : undefined,
    });
  }
  return out;
}

// BiblioCommons (library events). Entities carry the real data; items is the
// ordered id list. Branch + place entities both have geocoded centrePoints.
async function fromBiblio(src) {
  const budget = deadline();
  const start = chicagoDateKey(new Date());
  const end = chicagoDateKey(new Date(Date.now() + 45 * 864e5));
  const out = [];
  for (let page = 1; page <= 2; page++) {
    let j;
    try {
      j = await getJSON(`https://gateway.bibliocommons.com/v2/libraries/${src.lib}/events?startDate=${start}&endDate=${end}&limit=100&page=${page}`, 10000, budget);
    } catch { break; }
    const ids = (j.events && j.events.items) || [];
    const ents = j.entities || {};
    const evs = ents.events || {}, locs = ents.locations || {}, places = ents.places || {};
    const typesEnt = ents.eventTypes || {}, auds = ents.eventAudiences || {}, imgs = ents.images || {};
    for (const id of ids) {
      const e = (evs[id] || {}).definition;
      if (!e || e.isCancelled) continue;
      const m = String(e.start || "").match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
      if (!m) continue;
      const p = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5] };
      const title = decode(e.title);
      if (!title || isNoise(title)) continue;
      const locEnt = locs[e.branchLocationId] || places[e.nonBranchLocationId];
      const cp = locEnt && locEnt.mapLocation && locEnt.mapLocation.centrePoint;
      if (!cp || !cp.lat || !cp.lng) continue;
      if (cp.lat < 44.6 || cp.lat > 45.35 || cp.lng < -93.8 || cp.lng > -92.75) continue; // metro only
      const a = locEnt.address || {};
      const typeNames = (e.typeIds || []).map((t) => (typesEnt[t] || {}).name).filter(Boolean);
      const audNames = (e.audienceIds || []).map((t) => (auds[t] || {}).name).filter(Boolean);
      const img = imgs[e.featuredImageId];
      out.push({
        cat: classify(title, [...typeNames, ...audNames]) || src.fallback || "Social",
        name: title,
        day: dayKey(p),
        time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
        dur: duration(e.start, e.end),
        fmt: "in-person",
        loc: decode(locEnt.name || src.name),
        addr: decode([a.number && a.street ? `${a.number} ${a.street}` : a.street, a.city].filter(Boolean).join(", ")) || src.addr,
        lat: cp.lat, lng: cp.lng,
        types: ["Free", audNames[0] || typeNames[0] || ""].filter(Boolean).slice(0, 2),
        free: true,
        desc: short(e.description || "") || undefined,
        url: `https://${src.lib}.bibliocommons.com/events/${id}`,
        image: img && img.url,
        date: `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
        dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
        source: src.name,
        live: true,
        verified: true,
      });
    }
    const pg = j.events && j.events.pagination;
    if (!pg || page >= pg.pages) break;
  }
  return out;
}

// LiveWhale (UMN). Keeps only timed, in-person, located, non-canceled events —
// the raw feed is mostly all-day deadlines and webinars. No coordinates in the
// feed, so events are approx (list-only, no map pin) with the address shown.
async function fromLiveWhale(src) {
  const rows = await getJSON(src.url, 20000);
  const out = [];
  for (const e of (Array.isArray(rows) ? rows : [])) {
    if (e.is_all_day || e.is_canceled || e.is_online || !e.location) continue;
    const m = String(e.date_iso || "").match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!m) continue;
    const p = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5] };
    const title = decode(e.title);
    if (!title || isNoise(title)) continue;
    out.push({
      cat: classify(title + " " + decode(e.description || "").slice(0, 120), [e.group_title]) || src.fallback || "Social",
      name: title,
      day: dayKey(p),
      time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
      dur: duration(e.date_iso, e.date2_iso),
      fmt: "in-person",
      loc: decode(e.group_title || src.name),
      addr: decode(e.location),
      lat: src.lat, lng: src.lng, approx: true,
      types: e.cost ? [decode(e.cost).slice(0, 18)] : [],
      free: isFreeCost(decode(e.cost)) || undefined,
      price: costPrice(decode(e.cost)),
      desc: short(e.description || "") || undefined,
      url: e.url,
      date: `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
      dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
      source: src.name,
      live: true,
      verified: true,
    });
  }
  return out;
}

function cityPoint(city) {
  const c = String(city || "").toLowerCase();
  if (c.includes("st. paul") || c.includes("saint paul")) return { lat: 44.9537, lng: -93.0900 };
  if (c.includes("bloomington")) return { lat: 44.8408, lng: -93.2983 };
  if (c.includes("edina")) return { lat: 44.8897, lng: -93.3499 };
  if (c.includes("shoreview")) return { lat: 45.0791, lng: -93.1472 };
  if (c.includes("roseville")) return { lat: 45.0061, lng: -93.1566 };
  if (c.includes("richfield")) return { lat: 44.8833, lng: -93.2830 };
  if (c.includes("minnetonka")) return { lat: 44.9211, lng: -93.4687 };
  if (c.includes("eagan")) return { lat: 44.8041, lng: -93.1669 };
  if (c.includes("maplewood")) return { lat: 44.9530, lng: -93.0160 };
  if (c.includes("new brighton") || c.includes("arden hills")) return { lat: 45.0655, lng: -93.2019 };
  if (c.includes("hopkins")) return { lat: 44.9264, lng: -93.4055 };
  if (c.includes("st. louis park") || c.includes("saint louis park")) return { lat: 44.9483, lng: -93.3480 };
  if (c.includes("crystal") || c.includes("robbinsdale") || c.includes("brooklyn center")) return { lat: 45.0522, lng: -93.3100 };
  if (c.includes("woodbury")) return { lat: 44.9239, lng: -92.9594 };
  return { lat: 44.9778, lng: -93.2650 };
}

function duration(start, end) {
  const mins = (Date.parse(end) - Date.parse(start)) / 60000;
  return Number.isFinite(mins) && mins > 0 && mins < 1440 ? Math.round(mins) : 120;
}

// "Music Trivia at Omni Winery & Tap Room, Roseville" -> "Omni Winery & Tap Room"
// Only trusts a trailing "at/@ <Proper Name>"; anything lowercase ("at the patio")
// or sentence-like is left alone so we never invent a venue.
function placeFromTitle(title) {
  const m = String(title || "").match(/\s(?:at|@)\s+([A-Z][^,?|]{2,44}?)\s*(?:[,!.]|$)/);
  const place = (m && m[1] || "").trim();
  if (!place || /^(the )?(patio|park|bar|home|my place|our place)$/i.test(place)) return "";
  return place;
}

async function fromMeetup(src) {
  const html = await getText(src.url);
  const match = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) throw new Error("Meetup data not found");
  const data = JSON.parse(match[1]);
  const found = [], seen = new Set();
  function walk(value) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(walk);
    if (value.eventUrl && value.dateTime && value.title && !seen.has(value.eventUrl)) {
      seen.add(value.eventUrl);
      found.push(value);
    }
    Object.values(value).forEach(walk);
  }
  walk(data.props && data.props.pageProps);
  // Meetup's page keeps an Apollo cache: an event's group, venue and photos are
  // {__ref:"Group:123"} links into it, not the objects. Follow them, or every
  // Meetup row loses its group name, photo and rating (found 2026-11-24).
  const apollo = (data.props && data.props.pageProps && data.props.pageProps.__APOLLO_STATE__) || {};
  const deref = (v) => (v && v.__ref ? apollo[v.__ref] || null : v || null);
  const photoUrl = (v) => {
    const ph = deref(v);
    if (!ph) return undefined;
    if (ph.highResUrl) return ph.highResUrl;
    if (ph.baseUrl && ph.id) return `${ph.baseUrl}${ph.id}/676x380.webp`;
    return undefined;
  };
  return found.map((e) => {
    const p = chicagoParts(Date.parse(e.dateTime));
    const g = deref(e.group) || {};
    e.group = g;
    const venue = deref(e.venue) || {};
    const rating = g.stats && g.stats.eventRatings;
    const rsvpN = Number((e.rsvps && e.rsvps.totalCount) || (e.going && e.going.totalCount) || 0);
    const point = cityPoint(venue.city);
    const address = [venue.address, venue.city, venue.state].filter(Boolean).join(", ");
    const going = rsvpN;
    const fee = e.feeSettings && Number(e.feeSettings.amount);
    const guessed = classify(`${e.title} ${(e.group && e.group.name) || ""}`);
    return {
      // Keyword Meetup scrapes pass cat so "board games" doesn't land in Social
      cat: src.cat || guessed || "Social",
      name: decode(e.title),
      day: dayKey(p),
      time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
      dur: duration(e.dateTime, e.endTime),
      fmt: e.isOnline || e.eventType === "ONLINE" ? "online" : e.eventType === "HYBRID" ? "hybrid" : "in-person",
      // Meetup often omits the venue, which left 67 cards reading "📍 Meetup" —
      // no help to someone deciding whether to go. Organizers usually put the
      // place in the title ("Music Trivia at Omni Winery"), so read it from there
      // before falling back to the group name.
      loc: decode(venue.name || placeFromTitle(e.title) || (e.group && e.group.name) || "Location on Meetup"),
      addr: decode(address || "Twin Cities"),
      lat: point.lat,
      lng: point.lng,
      approx: true,
      types: [going ? `${going} going` : "", e.group && e.group.name].filter(Boolean).slice(0, 2),
      url: e.eventUrl,
      image: photoUrl(e.displayPhoto) || photoUrl(e.featuredEventPhoto) || photoUrl(g.keyGroupPhoto) || photoUrl(g.groupPhoto),
      going: going > 0 ? going : undefined,
      group: g.name ? decode(g.name) : undefined,
      groupUrl: g.urlname ? `https://www.meetup.com/${g.urlname}/` : undefined,
      groupRating: rating && rating.totalRatings >= 5 ? Math.round(rating.average * 10) / 10 : undefined,
      groupRatings: rating && rating.totalRatings >= 5 ? rating.totalRatings : undefined,
      price: fee > 0 ? `$${fee}` : undefined,
      // Meetup shows a fee when there is one; none means RSVP costs nothing
      freeJoin: fee > 0 ? undefined : true,
      date: `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
      dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
      source: src.name,
      live: true,
      verified: true,
    };
  });
}

async function fromEventbrite(src) {
  const html = await getText(src.url);
  const match = html.match(/window\.__SERVER_DATA__\s*=\s*({[\s\S]*?})\s*;\s*window\.__REACT_QUERY_STATE__/i);
  if (!match) throw new Error("Eventbrite data not found");
  const data = JSON.parse(match[1]);
  const rows = data.search_data && data.search_data.events && data.search_data.events.results;
  if (!Array.isArray(rows)) throw new Error("Eventbrite results not found");
  const out = [];
  for (const e of rows) {
    if (e.is_cancelled || isNoise(e.name)) continue;
    const a = (e.primary_venue && e.primary_venue.address) || {};
    const p = parseLocal(`${e.start_date} ${e.start_time}`);
    if (!p) continue;
    const tags = (e.tags || []).map((t) => decode(t.display_name)).filter(Boolean);
    const venueName = decode(e.primary_venue && e.primary_venue.name || a.city || "Twin Cities");
    const address = decode(a.localized_address_display || [a.address_1, a.city, a.region].filter(Boolean).join(", "));
    if (src.venueMatch && !`${venueName} ${address}`.toLowerCase().includes(src.venueMatch.toLowerCase())) continue;
    const onlinePlace = /(?:^|\b)(online|virtual|zoom)(?:\b|$)/i.test(`${venueName} ${address}`);
    // Eventbrite's own demand flags. "salesEndSoon" is on half of everything
    // (it just means the date is close), so only the real ones count.
    const urgency = (e.urgency_signals && e.urgency_signals.messages) || [];
    const hot = urgency.includes("fewTickets") ? "Few tickets left" : urgency.includes("goingFast") ? "Selling fast" : undefined;
    out.push({
      cat: classify(e.name, tags) || classify(`${e.name} ${tags.join(" ")}`) || src.cat || "Social",
      name: decode(e.name),
      day: dayKey(p),
      time: e.start_time,
      dur: 120,
      fmt: e.is_online_event || onlinePlace ? "online" : "in-person",
      loc: venueName,
      addr: address,
      lat: parseFloat(a.latitude),
      lng: parseFloat(a.longitude),
      types: tags.slice(0, 2),
      desc: short(e.summary || "") || undefined,
      url: e.url,
      image: e.image && e.image.image_sizes && (e.image.image_sizes.medium || e.image.url),
      hot,
      date: e.start_date,
      dateLabel: `${DOW[dayKey(p)]}, ${MON[p.mo - 1]} ${p.d}`,
      source: src.name,
      live: true,
      verified: true,
    });
  }
  return out;
}

function chicagoDateKey(date) {
  const p = chicagoParts(date.getTime());
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

const MON3 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// "Sat, Aug 01" / "Sun, Aug 2" (Cabooze list) → wall-clock parts in Chicago year
function parseCaboozeDate(s, nowParts) {
  const m = String(s || "").match(/([A-Za-z]{3}),\s*([A-Za-z]{3})\s+(\d{1,2})/);
  if (!m) return null;
  const mo = MON3[m[2].toLowerCase()];
  if (!mo) return null;
  const d = +m[3];
  let y = nowParts.y;
  // Dec/Jan wrap: if listing month is far behind "now", it's next year
  if (mo < nowParts.mo - 1) y += 1;
  return { y, mo, d, h: 12, mi: 0 };
}

// "5 pm", "9:30 pm", "Doors: 10 pm // Show: 11 pm" → 24h HH:MM (prefer Show time)
function parseShowClock(s) {
  const str = String(s || "");
  const show = str.match(/Show:\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  const m = show || str.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!m) return "20:00";
  let h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  const ap = m[3].toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

function eventRow(src, { title, p, time, url, types, desc, cat, loc, addr, lat, lng }) {
  const day = dayKey(p);
  return {
    cat: cat || src.cat || classify(title) || src.fallback || "Music",
    name: title,
    day,
    time: time || "20:00",
    dur: src.dur || 180,
    fmt: "in-person",
    loc: loc || src.loc || src.name,
    addr: addr || src.addr,
    lat: lat != null ? lat : src.lat,
    lng: lng != null ? lng : src.lng,
    types: types || [],
    desc: desc || undefined,
    url: url || src.url,
    date: `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
    dateLabel: `${DOW[day]}, ${MON[p.mo - 1]} ${p.d}`,
    source: src.name,
    live: true,
    verified: true,
  };
}

// Cabooze RHP events grid HTML (Communion Sundays, concerts, patio shows)
async function fromCabooze(src) {
  const budget = deadline();
  const nowP = chicagoParts(Date.now());
  const pages = [src.url];
  // page 2 if present
  pages.push(src.url.replace(/\/?$/, "/page/2/"));
  const out = [];
  const seen = new Set();
  for (const pageUrl of pages) {
    if (budget.expired()) break;
    let html;
    try {
      html = await getText(pageUrl, 12000, budget);
    } catch {
      continue;
    }
    const re =
      /id="eventDate"[^>]*>\s*([^<]+)<\/div>[\s\S]{0,3000}?href="(https:\/\/cabooze\.com\/event\/[^"]+)"[^>]*title="([^"]+)"[\s\S]{0,2500}?(?:Show|Doors):\s*([^<\n]+)/gi;
    let m;
    while ((m = re.exec(html))) {
      const dateStr = m[1].trim();
      const url = m[2];
      const title = decode(m[3]);
      const clockRaw = m[4].replace(/\s+/g, " ").trim();
      if (!title || isNoise(title)) continue;
      const p = parseCaboozeDate(dateStr, nowP);
      if (!p) continue;
      const time = parseShowClock(clockRaw);
      const [hh, mm] = time.split(":").map(Number);
      p.h = hh;
      p.mi = mm;
      const k = title.toLowerCase() + "|" + p.y + p.mo + p.d + "|" + time;
      if (seen.has(k)) continue;
      seen.add(k);
      const types = [];
      if (/communion/i.test(title)) types.push("EDM", "21+");
      else if (/reggae|massive monday/i.test(title)) types.push("Reggae");
      else types.push("Live music", "21+");
      out.push(
        eventRow(src, {
          title,
          p,
          time,
          url,
          types,
          cat: "Music",
          loc: "The Cabooze",
          addr: src.addr,
          lat: src.lat,
          lng: src.lng,
        })
      );
    }

    // RHP collapses weekly series into one card. Expand its own performance
    // list so Massive Mondays / Taco Tunesday do not disappear after week one.
    for (const block of html.split(/<div class="rhp-event-series /i).slice(1)) {
      const head = block.match(/href="(https:\/\/cabooze\.com\/events\/category\/series\/[^"]+)"[^>]*title="([^"]+)"/i);
      if (!head) continue;
      const url = head[1];
      const title = decode(head[2]);
      const dates = /rhp-event-series-date[^>]*>\s*([A-Za-z]{3})\s+(\d{1,2})\s*<\/div>[\s\S]{0,500}?rhp-event-series-time[^>]*>\s*([^<]+)<\/div>/gi;
      let d;
      while ((d = dates.exec(block))) {
        const p = parseCaboozeDate(`Mon, ${d[1]} ${d[2]}`, nowP);
        if (!p) continue;
        const time = parseShowClock(d[3]);
        const [hh, mm] = time.split(":").map(Number);
        p.h = hh;
        p.mi = mm;
        const k = title.toLowerCase() + "|" + p.y + p.mo + p.d + "|" + time;
        if (seen.has(k)) continue;
        seen.add(k);
        const row = eventRow(src, {
          title,
          p,
          time,
          url,
          types: /reggae|massive monday/i.test(title) ? ["Reggae", "Weekly"] : ["Live music", "Weekly"],
          cat: "Music",
          loc: "The Cabooze",
          addr: src.addr,
          lat: src.lat,
          lng: src.lng,
        });
        if (/taco tunesday/i.test(title)) row.free = true;
        out.push(row);
      }
    }
  }
  return out;
}

// First Avenue family venues (Mainroom, Entry, Fine Line, Turf Club, Palace, Fitz)
const FIRSTAVE_VENUE_MAP = {
  "turf-club": { loc: "Turf Club", addr: "1601 University Ave W, St Paul", lat: 44.9556, lng: -93.1670 },
  "fine-line": { loc: "Fine Line", addr: "318 1st Ave N, Minneapolis", lat: 44.9836, lng: -93.2725 },
  "7th-st-entry": { loc: "7th St Entry", addr: "701 1st Ave N, Minneapolis", lat: 44.9784, lng: -93.2760 },
  "palace-theatre": { loc: "Palace Theatre", addr: "17 W 7th Pl, St Paul", lat: 44.9450, lng: -93.0980 },
  "the-fitzgerald-theater": { loc: "Fitzgerald Theater", addr: "10 E Exchange St, St Paul", lat: 44.9478, lng: -93.0965 },
  "first-avenue": { loc: "First Avenue", addr: "701 1st Ave N, Minneapolis", lat: 44.9784, lng: -93.2760 },
  "mpls-cpac": { loc: "MPLS CPAC", addr: "Minneapolis", lat: 44.9778, lng: -93.2650 },
  "state-theatre": { loc: "State Theatre", addr: "805 Hennepin Ave, Minneapolis", lat: 44.9746, lng: -93.2758 },
  "amsterdam-bar": { loc: "Amsterdam Bar & Hall", addr: "6 W 6th St, St Paul", lat: 44.9489, lng: -93.0947 },
  "icehouse-mpls": { loc: "Icehouse", addr: "2528 Nicollet Ave, Minneapolis", lat: 44.9559, lng: -93.2780 },
  "grand-casino-arena": { loc: "Grand Casino Arena", addr: "199 W Kellogg Blvd, St Paul", lat: 44.9448, lng: -93.1010 },
};

function parseTitleDate(title) {
  // "Zoso 10/8/26" / "Michael Che 8/29/26 (late)"
  const m = String(title || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  let y = +m[3];
  if (y < 100) y += 2000;
  return { y, mo: +m[1], d: +m[2], h: 20, mi: 0 };
}

// slug "2026-09-sapphic-factory-queer-joy-party" + title date "9/12/26"
function parseFirstAveDate(slug, title) {
  const fromTitle = parseTitleDate(title);
  if (fromTitle) return fromTitle;
  const m = String(slug || "").match(/^(\d{4})-(\d{2})-/);
  if (!m) return null;
  // month from slug only — day unknown; skip (title date is reliable when present)
  return null;
}

// /shows/ lists ONE calendar month per page. Reading only the bare URL meant
// October onward never loaded — 9 shows total for the busiest music calendar
// in town. Fetch every month the 45-day window touches and parse card by card.
function firstAveMonths() {
  const now = chicagoParts(Date.now());
  const end = chicagoParts(Date.now() + 45 * 864e5);
  const months = [];
  let y = now.y, mo = now.mo;
  while (y < end.y || (y === end.y && mo <= end.mo)) {
    months.push(`${y}${String(mo).padStart(2, "0")}01`);
    if (++mo > 12) { mo = 1; y++; }
  }
  return months;
}

async function fromFirstAve(src) {
  const budget = deadline();
  const base = src.listUrl || "https://first-avenue.com/shows/";
  const pages = await Promise.all(firstAveMonths().map((ymd) =>
    getText(`${base}?post_type=event&start_date=${ymd}`, 15000, budget).then((html) => ({ ymd, html }), () => null)
  ));
  if (!pages.some(Boolean)) throw new Error("First Avenue calendar unavailable");
  const out = [];
  const seen = new Set();
  for (const page of pages.filter(Boolean)) {
    for (const card of page.html.split(/<div class="show_list_item"/i).slice(1)) {
      // "postponed" / "Cancelled" / "Sold Out" badges: nothing to go to
      const status = (card.match(/class="status badge[^"]*"[^>]*>\s*<span>([^<]+)</i) || [])[1] || "";
      if (/cancel|postpon|sold out|resched/i.test(status)) continue;
      const head = card.match(/<h4[^>]*>\s*<a href="(https:\/\/first-avenue\.com\/event\/([^"\/]+)\/?)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!head) continue;
      const url = head[1].replace(/\/?$/, "/");
      const slug = decodeURIComponent(head[2]);
      let title = decode(head[3]);
      const support = decode((card.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i) || [])[1] || "");
      const tagline = decode((card.match(/<h6[^>]*>([\s\S]*?)<\/h6>/i) || [])[1] || "");
      if (!title || isNoise(title) || isUnavailableTitle(title)) continue;

      const monthM = card.match(/class="month"\s*>\s*([A-Za-z]{3,9})\s*</i);
      const dayM = card.match(/class="day"\s*>\s*(\d{1,2})\s*</i);
      const slugY = slug.match(/^(\d{4})-(\d{2})-/);
      let y = slugY ? +slugY[1] : +page.ymd.slice(0, 4);
      let mo = monthM ? MON3[monthM[1].slice(0, 3).toLowerCase()] : +page.ymd.slice(4, 6);
      let d = dayM ? +dayM[1] : null;
      // title date wins when present (multi-night runs: "Zoso 10/8/26")
      const fromTitle = parseTitleDate(title);
      if (fromTitle) ({ y, mo, d } = fromTitle);
      if (!mo || !d) continue;

      const venueSlug = ((card.match(/venue-([a-z0-9-]+)/i) || [])[1] || "").toLowerCase().replace(/-+$/, "");
      // The Cedar is its own source with real show times; don't list it twice
      if (venueSlug === "the-cedar-cultural-center") continue;
      const venueName = decode((card.match(/venue_name">\s*([^<]+?)\s*</i) || [])[1] || "");
      const venue = FIRSTAVE_VENUE_MAP[venueSlug]
        // a room we have no pin for: name it honestly, pin it approx downtown
        || (venueName ? { loc: venueName, addr: "Minneapolis", lat: 44.9778, lng: -93.2650, approx: true } : FIRSTAVE_VENUE_MAP["first-avenue"]);

      let time = "20:00";
      if (/\blate\b/i.test(title + " " + slug)) time = "22:00";
      else if (/\bearly\b/i.test(title + " " + slug)) time = "19:00";
      const [hh, mm] = time.split(":").map(Number);
      const p = { y, mo, d, h: hh, mi: mm };

      title = title
        .replace(/\s+\d{1,2}\/\d{1,2}\/\d{2,4}\s*/g, " ")
        .replace(/\s*\((early|late)( show)?\)\s*/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      const k = title.toLowerCase() + "|" + y + mo + d + "|" + venue.loc + "|" + time;
      if (seen.has(k)) continue;
      seen.add(k);

      const row = eventRow(src, {
        title,
        p,
        time,
        url,
        types: ["Live music", venue.loc],
        desc: [support, tagline.replace(/★/g, "").trim()].filter(Boolean).join(" · ") || undefined,
        cat: "Music",
        loc: venue.loc,
        addr: venue.addr,
        lat: venue.lat,
        lng: venue.lng,
      });
      const poster = (card.match(/background-image:\s*url\(([^)"']+)/i) || [])[1];
      if (poster) row.image = poster.replace(/&amp;/g, "&");
      if (venue.approx) row.approx = true;
      // No show time on the list page; 8 PM is the house default, so say so
      row.timeGuess = time === "20:00";
      out.push(row);
    }
  }
  return out;
}

// Big-league home games: the biggest crowds in town, and no venue calendar we
// read carries them. ESPN's public schedule API, home games only. The default
// schedule is whatever season is current (preseason in Sept for NBA/NHL), so
// hockey and basketball also read the regular season (seasontype=2).
const SPORTS_VENUES = {
  "U.S. Bank Stadium": { addr: "401 Chicago Ave, Minneapolis", lat: 44.9737, lng: -93.2581 },
  "Target Center": { addr: "600 N 1st Ave, Minneapolis", lat: 44.9795, lng: -93.2761 },
  "Target Field": { addr: "1 Twins Way, Minneapolis", lat: 44.9817, lng: -93.2776 },
  "Grand Casino Arena": { addr: "199 W Kellogg Blvd, St Paul", lat: 44.9448, lng: -93.1010 },
  "Huntington Bank Stadium": { addr: "420 23rd Ave SE, Minneapolis", lat: 44.9765, lng: -93.2246 },
  "Allianz Field": { addr: "400 Snelling Ave N, St Paul", lat: 44.9530, lng: -93.1650 },
};
const HOME_TEAMS = [
  { team: "Vikings", league: "NFL", path: "football/nfl", id: "min", home: "U.S. Bank Stadium", dur: 200 },
  { team: "Wild", league: "NHL", path: "hockey/nhl", id: "min", home: "Grand Casino Arena", dur: 160, regular: true },
  { team: "Timberwolves", league: "NBA", path: "basketball/nba", id: "min", home: "Target Center", dur: 150, regular: true },
  { team: "Lynx", league: "WNBA", path: "basketball/wnba", id: "min", home: "Target Center", dur: 140 },
  { team: "Twins", league: "MLB", path: "baseball/mlb", id: "min", home: "Target Field", dur: 180 },
  { team: "Gophers", league: "Big Ten football", path: "football/college-football", id: "135", home: "Huntington Bank Stadium", dur: 210 },
  { team: "Minnesota United", league: "MLS", path: "soccer/usa.1", id: "17362", home: "Allianz Field", dur: 120 },
];

function tzDateParts(ms, timeZone) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day };
}

async function fromSports(src) {
  const budget = deadline();
  const jobs = [];
  for (const t of HOME_TEAMS) {
    const url = `https://site.api.espn.com/apis/site/v2/sports/${t.path}/teams/${t.id}/schedule`;
    jobs.push({ t, url });
    if (t.regular) jobs.push({ t, url: url + "?seasontype=2" });
  }
  let firstErr = "";
  const miss = (e) => { firstErr = firstErr || String((e && e.message) || e); return null; };
  // site.web.api is the same data behind a different edge; try it if the first is refused
  const pages = await Promise.all(jobs.map((j) =>
    getJSON(j.url, 10000, budget, BROWSER_UA)
      .catch((e) => { miss(e); return getJSON(j.url.replace("//site.api.", "//site.web.api."), 8000, budget, BROWSER_UA); })
      .then((data) => ({ ...j, data }), miss)
  ));
  if (!pages.some(Boolean)) throw new Error("sports schedules unavailable" + (firstErr ? ` (${firstErr})` : ""));
  const out = [], seen = new Set();
  for (const page of pages.filter(Boolean)) {
    const { t } = page;
    for (const e of (page.data && page.data.events) || []) {
      const comp = (e.competitions || [])[0];
      if (!comp || comp.neutralSite || seen.has(e.id)) continue;
      const home = (comp.competitors || []).find((c) => c.homeAway === "home");
      const team = home && home.team || {};
      if (String(team.id) !== t.id && String(team.abbreviation || "").toLowerCase() !== t.id) continue;
      const state = comp.status && comp.status.type || {};
      if (state.state === "post" || /postpone|cancel|suspend/i.test(state.name || "")) continue;
      const ms = Date.parse(e.date);
      if (!Number.isFinite(ms)) continue;
      seen.add(e.id);
      // Unscheduled kickoff: ESPN parks it at midnight Eastern, which is the
      // evening BEFORE in Minnesota. Take the date in Eastern; say "Time TBA".
      const tba = comp.timeValid === false || e.timeValid === false;
      const p = tba ? { ...tzDateParts(ms, "America/New_York"), h: 19, mi: 0 } : chicagoParts(ms);
      const venueName = decode(comp.venue && comp.venue.fullName || t.home);
      const v = SPORTS_VENUES[venueName] || SPORTS_VENUES[t.home];
      const link = (e.links || []).find((l) => (l.rel || []).includes("desktop")) || (e.links || [])[0];
      const row = eventRow(src, {
        title: decode(e.name || e.shortName),
        p,
        time: `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`,
        url: link && link.href,
        types: [`${t.team} home game`, t.league],
        cat: "Sports",
        loc: venueName,
        addr: v.addr,
        lat: v.lat,
        lng: v.lng,
      });
      row.dur = t.dur;
      row.sport = t.team;
      if (tba) row.tba = true;
      out.push(row);
    }
  }
  return out;
}

// Fixed recurring community events with a public published schedule (no API)
// schema.org Event blocks in the page; weekly ones (eventSchedule.byDay) repeat for ~6 weeks
async function fromJsonLd(src) {
  const html = await getText(src.url, 15000);
  const evs = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      [].concat(j["@graph"] || j).forEach((x) => /Event$/.test(x["@type"] || "") && evs.push(x));
    } catch {}
  }
  const out = [];
  const today = chicagoParts(Date.now());
  const todayStr = `${today.y}-${String(today.mo).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  for (const e of evs) {
    const sch = e.eventSchedule || {};
    const byDay = [].concat(sch.byDay || []).map((d) => DAYS.indexOf(String(d).split("/").pop())).filter((d) => d >= 0);
    const time = sch.startTime || (String(e.startDate).match(/T(\d\d:\d\d)/) || [])[1] || "19:00";
    const [hh, mm] = time.split(":").map(Number);
    const dates = [];
    if (byDay.length && sch.repeatFrequency === "P1W") {
      for (let i = 0; i < 42; i++) {
        const dt = new Date(today.y, today.mo - 1, today.d + i);
        if (byDay.includes(dt.getDay())) dates.push({ y: dt.getFullYear(), mo: dt.getMonth() + 1, d: dt.getDate() });
      }
    } else {
      const d = String(e.startDate || "").match(/^(\d{4})-(\d\d)-(\d\d)/);
      if (d && d[0] >= todayStr) dates.push({ y: +d[1], mo: +d[2], d: +d[3] });
    }
    const title = String(e.name || "").replace(/\s+at\s+.*$/i, "").trim() || src.name;
    for (const p of dates) {
      p.h = hh;
      p.mi = mm;
      const row = eventRow(src, { title, p, time, url: e.url || src.url, types: [], cat: classify(title) || src.cat, desc: e.description, loc: src.name });
      if (e.isAccessibleForFree === true) row.free = true;
      out.push(row);
    }
  }
  return out;
}

// Mindbody branded-web schedule: a Next.js page whose streamed data holds this
// week's class sessions as JSON ({"id":"cinst_…","name",…,"startDateTime" UTC,"duration"})
async function fromMindbody(src) {
  const html = await getText(src.url, 15000);
  let flight = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { flight += JSON.parse(m[1]); } catch {}
  }
  const out = [];
  const seen = new Set();
  const re = /\{"id":"cinst_[^"]+","name":"((?:[^"\\]|\\.)*)"[\s\S]*?"startDateTime":"([^"]+)","duration":(\d+)/g;
  for (const m of flight.matchAll(re)) {
    let title;
    try { title = decode(JSON.parse(`"${m[1]}"`)).replace(/\s+/g, " ").trim(); } catch { continue; }
    const ms = Date.parse(m[2].replace(/\.\d+Z$/, "Z"));
    if (!isFinite(ms)) continue;
    // hybrid classes are listed twice (room + Zoom section) — keep the room one
    const online = /\bzoom\b/i.test(title) && !/in[- ]person/i.test(title);
    const key = ms + "|" + online;
    if (seen.has(key) || (online && seen.has(ms + "|false"))) continue;
    seen.add(key);
    const p = chicagoParts(ms);
    const time = String(p.h).padStart(2, "0") + ":" + String(p.mi).padStart(2, "0");
    const name = title.replace(/\s*-\s*(?:In Person|Zoom)\s+Hybrid\s+Sec\.?\s*\d+\s*-?\s*/i, " — ").replace(/\s{2,}/g, " ");
    const row = eventRow(src, { title: name, p, time, url: src.base, types: [], cat: classify(name) || src.fallback, loc: src.name });
    row.dur = +m[3];
    if (online) { row.fmt = "online"; row.loc = `Online · ${src.name}`; }
    out.push(row);
  }
  return out;
}

// HeyPeers organization page: cards with "Tuesday, Oct 20 | 06:00pm CDT" (no
// year), 10 per page; hosts' names are left out
async function fromHeyPeers(src) {
  const MON3 = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const today = chicagoParts(Date.now());
  const out = [];
  for (let page = 1; page <= 3; page++) {
    const html = await getText(`${src.url}?page=${page}`, 15000);
    const cards = html.split(/<div class="w-full bg-white border/).slice(1);
    for (const c of cards) {
      const href = (c.match(/href="(\/meetings\/\d+\/details)"/) || [])[1];
      const title = decode(((c.match(/href="\/meetings\/\d+\/details">([^<]+)</) || [])[1] || "").trim());
      const desc = decode(((c.match(/<p class="mb-4[^"]*">([^<]+)</) || [])[1] || "").trim());
      const w = c.match(/\w+day, (\w{3}) (\d{1,2}) \| (\d{1,2}):(\d\d)(am|pm) C[DS]T/i);
      if (!href || !title || !w) continue;
      const mo = MON3.indexOf(w[1].toLowerCase()) + 1;
      if (!mo) continue;
      // no year: a month before this one means next year
      const y = mo < today.mo ? today.y + 1 : today.y;
      const h = (+w[3] % 12) + (/pm/i.test(w[5]) ? 12 : 0);
      const p = { y, mo, d: +w[2], h, mi: +w[4] };
      const row = eventRow(src, { title, p, time: String(h).padStart(2, "0") + ":" + w[4], url: "https://heypeers.com" + href, types: src.types || [], cat: "Zen", desc, loc: `Online · ${src.name}`, addr: src.addr });
      row.dur = 60;
      row.fmt = "online";
      row.support = src.support;
      out.push(row);
    }
    if (cards.length < 10) break;
  }
  return out;
}

// GriefShare / DivorceCare finder: one server-rendered page, every group's pin,
// weekday, session dates and Central time in data- attributes
async function fromChurchFinder(src) {
  const html = await getText(src.url, 15000);
  const today = chicagoParts(Date.now());
  const t0 = new Date(today.y, today.mo - 1, today.d);
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const toDate = (str, yearHint) => {
    const m = String(str).match(/([A-Za-z]+)\s+(\d{1,2})(?:,\s*(\d{4}))?/);
    if (!m) return null;
    const mo = MONTHS.indexOf(m[1].toLowerCase());
    if (mo < 0) return null;
    return new Date(+(m[3] || yearHint), mo, +m[2]);
  };
  // "5–6:30pm CT", "10am–12pm CT", "11–12:30pm CT"
  const clock = (str) => {
    const m = String(str).replace(/\s/g, "").match(/^(\d{1,2})(?::(\d\d))?(am|pm)?[–-](\d{1,2})(?::(\d\d))?(am|pm)/i);
    if (!m) return null;
    const h24 = (h, ap) => (+h % 12) + (/pm/i.test(ap) ? 12 : 0);
    const end = h24(m[4], m[6]) * 60 + +(m[5] || 0);
    let start = h24(m[1], m[3] || m[6]) * 60 + +(m[2] || 0);
    if (!m[3] && start > end) start -= 720;
    return { start, dur: Math.max(30, end - start) };
  };
  const out = [];
  const base = new URL(src.url).origin + "/";
  for (const m of html.matchAll(/<div class="group-search-result[^"]*"([^>]*)>\s*<a[^>]*href="([^"]*)"/g)) {
    const d = Object.fromEntries([...m[1].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((x) => [x[1], decode(x[2])]));
    const lat = parseFloat(d.lat), lng = parseFloat(d.lng);
    const t = clock(d.time);
    if (!t || !isFinite(lat)) continue;
    // next-meeting has no year: it is the first date on or after today
    let next = toDate(d["next-meeting"], today.y);
    if (!next) continue;
    if (next < t0) next.setFullYear(next.getFullYear() + 1);
    const oneTime = d["is-event"] === "true" || /one-time/i.test(d["date-range"] || "");
    let last = next;
    if (!oneTime) {
      // "September 15–December  8, 2026" or "October 10, 2026–January 23, 2027"
      const [a, b] = String(d["date-range"] || "").split(/[–-]/);
      const endYear = (String(b).match(/\d{4}/) || [])[0] || next.getFullYear();
      last = toDate(b && /[A-Za-z]/.test(b) ? b : `${(a || "").match(/[A-Za-z]+/)?.[0]} ${b}`, endYear) || next;
    }
    const horizon = new Date(t0.getTime() + (src.days || 42) * 864e5);
    const label = oneTime ? d["event-label"].replace(/\s+Event$/i, "") : src.group;
    for (let day = new Date(next); day <= last && day <= horizon; day.setDate(day.getDate() + 7)) {
      const p = { y: day.getFullYear(), mo: day.getMonth() + 1, d: day.getDate(), h: Math.floor(t.start / 60), mi: t.start % 60 };
      const time = String(p.h).padStart(2, "0") + ":" + String(p.mi).padStart(2, "0");
      const row = eventRow(src, { title: label, p, time, url: base + m[2].replace(/^\//, ""), types: [], cat: "Learn", desc: src.desc, loc: d["church-name"], addr: d["location-line"], lat, lng });
      row.dur = t.dur;
      row.support = src.support;
      if (d["delivery-method"] === "online") { row.fmt = "online"; row.loc = `Online · ${src.name}`; }
      out.push(row);
      if (oneTime) break;
    }
  }
  return out;
}

function fromStanding(src) {
  const out = [];
  const now = new Date();
  const today = chicagoParts(now.getTime());
  // generate next ~45 days of occurrences
  for (let i = 0; i < 50; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const p = chicagoParts(dt.getTime());
    // skip past days
    const dateStr = `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
    const todayStr = `${today.y}-${String(today.mo).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
    if (dateStr < todayStr) continue;

    let ok = false;
    if (src.rule === "sundaysExceptFirst") {
      // JS: 0 = Sunday. First Sunday of month = day 1–7.
      const jsDay = new Date(p.y, p.mo - 1, p.d).getDay();
      ok = jsDay === 0 && p.d > 7;
    } else if (src.rule === "everySunday") {
      ok = new Date(p.y, p.mo - 1, p.d).getDay() === 0;
    }
    if (!ok) continue;

    const [hh, mm] = (src.time || "11:00").split(":").map(Number);
    p.h = hh;
    p.mi = mm;
    out.push(
      eventRow(src, {
        title: src.title || src.name,
        p,
        time: src.time || "11:00",
        url: src.url,
        types: src.types || [],
        cat: src.cat || "Music",
        loc: src.loc,
        addr: src.addr,
        lat: src.lat,
        lng: src.lng,
        desc: src.desc,
      })
    );
  }
  return out;
}


// ---- Civic meetings --------------------------------------------------------
// St. Paul runs on Legistar, which has a free public JSON API. It lists only
// about a week ahead, so the Wednesday council meeting (3:30 PM, every week)
// is also filled in for the weeks the feed hasn't reached yet, marked as the
// usual time rather than a posted agenda.
const LEGISTAR_SKIP = /organizational committee|penfield/i;
function legistarTitle(body, city) {
  const b = String(body || "").trim();
  if (/^city council$/i.test(b)) return `${city} City Council meeting`;
  if (/^budget committee$/i.test(b)) return `${city} City Council budget committee`;
  if (/legislative hearings?$/i.test(b)) return `${city} legislative hearing (code & property appeals)`;
  if (/hearing|meeting|committee|board|commission|council|authority/i.test(b)) return `${city} ${b}${/committee|authority|board|commission$/i.test(b) ? " meeting" : ""}`;
  return `${city} ${b} meeting`;
}
function clock12(t) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(t || "").trim());
  if (!m) return null;
  let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12;
  return { h, mi: +m[2] };
}
async function fromLegistar(src) {
  const now = new Date();
  const end = new Date(now.getTime() + 60 * 864e5);
  const filter = `EventDate ge datetime'${chicagoDateKey(now)}' and EventDate le datetime'${chicagoDateKey(end)}'`;
  const rows = await getJSON(`https://webapi.legistar.com/v1/${src.client}/events?$filter=${encodeURIComponent(filter)}&$orderby=EventDate`, 15000);
  const city = "St. Paul";
  const out = [];
  const councilDays = new Set();
  for (const r of rows) {
    if (!r || !r.EventDate || LEGISTAR_SKIP.test(r.EventBodyName || "")) continue;
    if (/cancel/i.test(r.EventAgendaStatusName || "") || /cancel/i.test(r.EventComment || "")) continue;
    const [y, mo, d] = r.EventDate.slice(0, 10).split("-").map(Number);
    const c = clock12(r.EventTime);
    // "1:00 AM" is how Legistar shows a meeting with no time entered
    const tba = !c || c.h < 6;
    const p = { y, mo, d, h: tba ? 9 : c.h, mi: tba ? 0 : c.mi };
    const time = `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
    const body = r.EventBodyName || "";
    if (/^city council$/i.test(body)) councilDays.add(r.EventDate.slice(0, 10));
    const hearing = /hearing/i.test(body);
    const loc = String(r.EventLocation || "").replace(/\s+/g, " ").trim();
    const row = eventRow(src, {
      title: legistarTitle(body, city), p, time, url: r.EventInSiteURL || src.url,
      types: ["Free", hearing ? "Public hearing" : "Public meeting"],
      desc: `Open to the public${r.EventAgendaFile ? " — agenda is posted" : " — agenda not posted yet"}. ${loc ? loc + ". " : ""}Tap for the agenda, video and how to speak.`,
      cat: "Civic",
      loc: /city hall|courthouse|council chambers|room \d/i.test(loc) ? "St. Paul City Hall" : (loc.split(/[,;]/)[0] || src.loc),
    });
    row.dur = /^city council$/i.test(body) ? 120 : 90;
    if (tba) row.tba = true;
    if (/remote|zoom|virtual|webex/i.test(loc)) row.fmt = "hybrid";
    out.push(row);
  }
  // Weeks the feed hasn't reached: the council's regular Wednesday 3:30 PM.
  const todayStr = chicagoDateKey(now);
  for (let i = 0; i < 60; i++) {
    const dt = new Date(now.getTime() + i * 864e5);
    const p0 = chicagoParts(dt.getTime());
    const key = `${p0.y}-${String(p0.mo).padStart(2, "0")}-${String(p0.d).padStart(2, "0")}`;
    if (key < todayStr || new Date(Date.UTC(p0.y, p0.mo - 1, p0.d)).getUTCDay() !== 3 || councilDays.has(key)) continue;
    // only guess beyond the last posted week; inside it, no row means no meeting
    const lastPosted = rows.length ? rows[rows.length - 1].EventDate.slice(0, 10) : todayStr;
    if (key <= lastPosted) continue;
    const row = eventRow(src, {
      title: `${city} City Council meeting`, p: { ...p0, h: 15, mi: 30 }, time: "15:30",
      url: src.url, types: ["Free", "Public meeting", "Usual schedule"],
      desc: "The council usually meets Wednesdays at 3:30 PM in Council Chambers (3rd floor, City Hall). The agenda posts about a week ahead, and holidays can move a meeting — tap to check.",
      cat: "Civic", loc: "St. Paul City Hall",
    });
    row.dur = 120; row.timeGuess = true;
    out.push(row);
  }
  return out;
}

// Dated hearings read from the governments' own pages (2026-11-05). These are
// once-a-year budget meetings; past dates fall off on their own. Re-check the
// links each fall — dates move.
const CIVIC_HEARINGS = [
  { date: "2026-11-30", time: "18:00", name: "St. Paul budget & tax levy hearing (Truth in Taxation)", loc: "St. Paul City Hall", addr: "15 W Kellogg Blvd, Council Chambers (3rd floor), St Paul", lat: 44.9443, lng: -93.0937,
    url: "https://www.stpaul.gov/departments/financial-services/saint-pauls-budget", desc: "The city's public hearing on its proposed 2027 budget and property tax levy — a chance to give testimony. Date and time as posted by the Dayton's Bluff Community Council; confirm on the city's budget page." },
  { date: "2026-12-01", time: "18:00", name: "Hennepin County budget & tax levy hearing (Truth in Taxation)", loc: "Hennepin County Government Center", addr: "300 S 6th St, Minneapolis", lat: 44.9758, lng: -93.2666,
    url: "https://www.hennepincounty.gov/services/property/property-taxes/truth-in-taxation-meetings", desc: "Public meeting on the proposed 2027 county budget and property tax levy. Room A-2400. Anyone can speak." },
  { date: "2026-12-02", time: "18:00", name: "Metropolitan Council budget & tax levy hearing (Truth in Taxation)", loc: "Metropolitan Council chambers", addr: "390 Robert St N, St Paul", lat: 44.9546, lng: -93.0948,
    url: "https://www.hennepincounty.gov/services/property/property-taxes/truth-in-taxation-meetings", desc: "Metropolitan Council's public meeting on its proposed 2027 budget and levy (time/place as listed by Hennepin County's tax notice page)." },
  { date: "2026-12-03", time: "18:00", name: "Ramsey County final budget & tax levy hearing (Truth in Taxation)", loc: "Ramsey County Courthouse / St. Paul City Hall", addr: "15 W Kellogg Blvd, St Paul", lat: 44.9443, lng: -93.0937,
    url: "https://www.ramseycountymn.gov/events/2026-12-03/truth-taxation-final-public-hearing-proposed-2027-supplemental-county-budget-tax-levy", desc: "Final public hearing on Ramsey County's proposed 2027 supplemental budget and tax levy. Register to speak through the Chief Clerk's office (651-266-9200)." },
  { date: "2026-12-15", time: "18:05", name: "Minneapolis budget hearing & council vote (Truth in Taxation)", loc: "Minneapolis City Hall", addr: "350 S 5th St, Room 380, Minneapolis", lat: 44.9775, lng: -93.2655,
    url: "https://www.minneapolismn.gov/news/2026/august/council-budget-next-steps/", desc: "The last public hearing on the 2027 city budget; the council votes to adopt it right after." },
];
// Nearby cities' own budget hearings, as listed on Hennepin County's tax notice page.
const SUBURB_HEARINGS = [
  ["Hopkins", "2026-11-30", "18:30", "1010 First St S", 44.9240, -93.4110],
  ["Edina", "2026-12-01", "19:00", "4801 W 50th St", 44.9140, -93.3390],
  ["Richfield", "2026-12-01", "18:30", "6700 Portland Ave S", 44.8750, -93.2830],
  ["Golden Valley", "2026-12-01", "18:30", "7800 Golden Valley Rd", 44.9930, -93.3750],
  ["Robbinsdale", "2026-12-01", "19:00", "4100 Lakeview Ave N", 45.0300, -93.3340],
  ["St. Louis Park", "2026-12-07", "18:15", "5005 Minnetonka Blvd", 44.9480, -93.3470],
  ["Minnetonka", "2026-12-07", "18:00", "14600 Minnetonka Blvd", 44.9380, -93.4580],
  ["Brooklyn Park", "2026-12-07", "18:00", "5200 85th Ave N", 45.1050, -93.3550],
  ["Maple Grove", "2026-12-07", "19:30", "12800 Arbor Lakes Pkwy", 45.0990, -93.4570],
  ["St. Anthony", "2026-12-08", "19:00", "3301 Silver Lake Rd", 45.0210, -93.2180],
].map(([city, date, time, addr, lat, lng]) => ({ date, time, name: `${city} budget & tax levy hearing (Truth in Taxation)`, loc: `${city} City Hall`, addr: `${addr}, ${city}`, lat, lng,
  url: "https://www.hennepincounty.gov/services/property/property-taxes/truth-in-taxation-meetings", desc: `${city}'s public hearing on its proposed 2027 budget and property tax levy. Date and time as listed by Hennepin County — confirm with the city.` }));
function fromCivicStatic(src) {
  return [...CIVIC_HEARINGS, ...SUBURB_HEARINGS].map((h) => {
    const [y, mo, d] = h.date.split("-").map(Number);
    const [hh, mm] = h.time.split(":").map(Number);
    const row = eventRow(src, { title: h.name, p: { y, mo, d, h: hh, mi: mm }, time: h.time, url: h.url,
      types: ["Free", "Budget hearing", "Public comment"], desc: h.desc, cat: "Civic", loc: h.loc, addr: h.addr, lat: h.lat, lng: h.lng });
    row.dur = 120; row.hearing = true;
    return row;
  });
}

// Weather is the deciding factor for an outdoor plan in Minnesota. api.weather.gov
// is free and keyless; its hourly forecast runs ~6.5 days, which covers the
// default views. One fetch for the metro (events here are within ~15 miles, well
// inside a single NWS grid cell's usefulness) — per-event lookups would be
// hundreds of requests for no real accuracy gain.
// Only trust "free" when the source says so. Eventbrite's search payload carries
// no price at all, so the front-end chip means "stated free by the venue/library",
// not "we checked" — better a smaller honest set than a chip that lies.
// "$15", "$10 - $25", "$12 adv / $15 door" -> short price text; anything else -> undefined
function costPrice(cost) {
  const c = String(cost || "").replace(/\s+/g, " ").trim();
  if (!c || isFreeCost(c) || !/\$\s?\d/.test(c)) return undefined;
  return c.length > 22 ? (c.match(/\$\s?\d+(?:\.\d\d)?(?:\s?[-–]\s?\$?\d+(?:\.\d\d)?)?/) || [c.slice(0, 22)])[0] : c;
}
function isFreeCost(cost) {
  const c = String(cost || "").trim();
  if (!c) return false;
  return /^(free|no charge|no cost|donation|\$?0(\.00)?)$/i.test(c);
}

const OUTDOOR_CATS = new Set(["Outdoors", "Fitness", "Volunteer", "Family"]);

async function addWeather(events) {
  let periods;
  try {
    const pt = await getJSON("https://api.weather.gov/points/44.9778,-93.2650", 6000);
    const url = pt.properties && pt.properties.forecastHourly;
    if (!url) return;
    const fc = await getJSON(url, 8000);
    periods = fc.properties && fc.properties.periods;
    if (!Array.isArray(periods)) return;
  } catch {
    return; // forecast is a bonus, never a reason to fail the response
  }

  // index by local "YYYY-MM-DDTHH" so lookup is a plain string match
  const byHour = new Map();
  for (const p of periods) {
    const m = String(p.startTime || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2})/);
    if (m) byHour.set(m[1] + "T" + m[2], p);
  }

  for (const e of events) {
    if (!OUTDOOR_CATS.has(e.cat) || e.fmt === "online") continue;
    const p = byHour.get(e.date + "T" + e.time.slice(0, 2));
    if (!p) continue;
    const pop = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
    e.wx = {
      temp: p.temperature,
      unit: p.temperatureUnit || "F",
      summary: p.shortForecast || "",
      pop: Number.isFinite(pop) ? pop : null,
    };
  }
}

// The metro, generously: 40 mi from the middle of the two downtowns reaches
// Stillwater, Hastings and the far suburbs. Eventbrite's city pages leak
// Mankato, Rochester and Eau Claire; Squarespace defaults to New York.
function inMetro(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return false;
  const r = (x) => (x * Math.PI) / 180;
  // Feed reaches 50 mi from downtown St. Paul; the page's "miles away" picker (default 25) narrows it.
  const a = Math.sin(r(lat - 44.9537) / 2) ** 2 + Math.cos(r(44.9537)) * Math.cos(r(lat)) * Math.sin(r(lng + 93.09) / 2) ** 2;
  return 3959 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= 50;
}

// —— Popularity ——
// Nobody publishes attendance, so add up the public signals there are. Each
// one is something a person could check, and popWhy carries the best of them
// to the card ("212 going", "Few tickets left", "Arena · Target Center").
const ROOM_TIERS = [
  [/u\.?s\.? bank stadium|huntington bank stadium|target field|allianz field/i, 40, "Stadium"],
  [/target center|grand casino arena|xcel energy center|\barmory\b/i, 34, "Arena"],
  [/palace theatre|state theatre|orpheum|^first avenue$|mpls cpac|orchestra hall|ordway|guthrie/i, 24, "Big room"],
  [/fitzgerald|fine line|dakota|\bcedar\b|pantages|varsity theater|parkway theater/i, 14, ""],
  [/turf club|7th st entry|amsterdam|icehouse|cabooze|^berlin$|white squirrel|hook and ladder|bryant lake bowl|can can wonderland/i, 8, ""],
  [/como (zoo|park)|science museum|bell museum|american swedish institute|walker art|surly|malcolm yards/i, 5, ""],
];
const SPECIAL = /\b(festival|fest|oktoberfest|album release|record release|release (?:show|party)|anniversary|premiere|opening night|farewell|reunion|final show|gala|parade|block party|marathon|halloween|haunted|night market|homecoming)\b/i;

// "VIP Event: Alicia Witt: Album Release" and "Alicia Witt (late)" are the
// same show for anyone deciding where to go tonight.
function repeatName(name) {
  return String(name || "").toLowerCase()
    .replace(/^vip( event)?\s*[:\-–]\s*/, "")
    .replace(/\((?:early|late)(?: show)?\)|\b(?:early|late) show\b|\bnight (?:one|two|three|\d)\b|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/g, " ")
    .replace(/\W+/g, " ").trim();
}

// Real listings, but appointments and info sessions, not a night out.
const NICHE = /birth center|childbirth|prenatal|breastfeed|newborn care|parkinson|dementia|alzheimer|caregiver|medicare|estate planning|homebuy|first[- ]time home|retirement planning|financial planning|webinar|info(?:rmation(?:al)?)? session|orientation|open house|job fair|career fair|hiring event/i;

function popularity(e, runs, sameDay, buzz) {
  let s = 10;
  const why = [];
  // Eventbrite's "few tickets" fires on 12-seat workshops too, so it nudges, not crowns.
  if (e.hot) { s += e.hot === "Few tickets left" ? 8 : 6; why.push(e.hot); }
  if (e.going) { s += Math.min(30, Math.round(e.going / 2)); if (e.going >= 15) why.push(`${e.going} going`); }
  if (e.sport) { s += 6; why.push(`${e.sport} home game`); }
  const room = ROOM_TIERS.find(([re]) => re.test(e.loc || ""));
  if (room) { s += room[1]; if (room[2] && !e.sport) why.push(`${room[2]} · ${e.loc}`); }
  if (buzz > 1) { s += Math.min(20, (buzz - 1) * 10); why.push(`On ${buzz} calendars`); }
  const special = String(e.name || "").match(SPECIAL);
  if (special) { s += 10; why.push(special[1][0].toUpperCase() + special[1].slice(1).toLowerCase()); }
  // one night only beats the ninth showing of the same thing this month
  if (runs === 1) s += 10;
  else if (runs <= 4) s += 4;
  else if (runs >= 8) s -= 14;
  if (sameDay > 1) s -= 6;
  if (e.image) s += 4;
  if (e.desc) s += 2;
  if (e.free) s += 2;
  // civic meetings have no crowd counts, so give them a floor that shows them
  if (e.cat === "Civic") {
    if (e.hearing || /hearing|budget|truth in taxation/i.test(e.name || "")) { s += 22; why.push("Public hearing"); }
    else s += 10;
    if (e.timeGuess) s -= 6;
  }
  if (e.cat === "Family") s -= 4;
  if (e.cat === "Learn") s -= 3;
  if (e.fmt === "online") s -= 12;
  if (NICHE.test(e.name || "")) s -= 12;
  const dow = new Date(e.date + "T12:00:00Z").getUTCDay();
  if ((dow === 5 || dow === 6) && e.time >= "17:00") s += 3;
  return { pop: Math.max(0, Math.round(s)), popWhy: why.slice(0, 2) };
}

async function readSource(src, startISO, endISO) {
  if (src.type === "ics") return parseICS(await getText(src.url), src);
  if (src.type === "commonground") return fromCommonGround(src);
  if (src.type === "biblio") return fromBiblio(src);
  if (src.type === "livewhale") return fromLiveWhale(src);
  if (src.type === "squarespace") return fromSquarespace(src);
  if (src.type === "rss") return fromRSS(src);
  if (src.type === "opendate") return fromOpenDate(src);
  if (src.type === "meetup") return fromMeetup(src);
  if (src.type === "eventbrite") return fromEventbrite(src);
  if (src.type === "cabooze") return fromCabooze(src);
  if (src.type === "firstave") return fromFirstAve(src);
  if (src.type === "sports") return fromSports(src);
  if (src.type === "standing") return fromStanding(src);
  if (src.type === "jsonld") return fromJsonLd(src);
  if (src.type === "churchfinder") return fromChurchFinder(src);
  if (src.type === "mindbody") return fromMindbody(src);
  if (src.type === "heypeers") return fromHeyPeers(src);
  if (src.type === "legistar") return fromLegistar(src);
  if (src.type === "civicstatic") return fromCivicStatic(src);
  return fromTribe(src, startISO, endISO);
}

// Backup copy of sources that block Vercel's servers by IP (Cloudflare 403s
// there, fine from a home connection). Made by `node scripts/backup-blocked.cjs`
// on a Mac; used only when the live read fails, and ignored once 75 days old.
let BACKUP = {};
try { BACKUP = require("./_backup.json"); } catch {}
const backupFresh = () => BACKUP.taken && Date.now() - Date.parse(BACKUP.taken) < 75 * 864e5;

module.exports = async (req, res) => {
  const now = new Date();
  const end = new Date(now.getTime() + 45 * 864e5); // next 45 days
  const startISO = chicagoDateKey(now) + " 00:00:00";
  const endISO = chicagoDateKey(end) + " 23:59:59";
  const endStr = chicagoDateKey(end);
  const todayStr = chicagoDateKey(now);

  const sources = [];
  hostQueues.clear(); // serverless containers are reused between requests
  const results = await Promise.allSettled(
    SOURCES.map((src) => hostGate(hostKeyFor(src), async () => {
      try {
        return { src, list: await readSource(src, startISO, endISO) };
      } catch (e) {
        const saved = backupFresh() && BACKUP.events && BACKUP.events[src.name];
        if (!saved) throw e;
        return { src, list: saved.map((x) => ({ ...x })), backup: BACKUP.taken };
      }
    }))
  );

  let events = [];
  results.forEach((r, i) => {
    const src = SOURCES[i];
    if (r.status === "fulfilled") {
      // noise + metro checks run here too: not every adapter screens titles,
      // and a Squarespace or Eventbrite pin can land in New York or Mankato
      let list = r.value.list.filter((e) => e.date >= todayStr && e.date <= endStr &&
        inMetro(e.lat, e.lng) && !isUnavailableTitle(e.name) &&
        ((e.cat === "Civic" && (src.civic || src.type === "legistar" || src.type === "civicstatic" || CIVIC_RE.test(e.name))) || (!isNoise(e.name) && !isJunk(e.name, e.cat === "Business"))));
      if (src.civic) list = list.filter((e) => !/truth in taxation/i.test(e.name));
      // Meetup/Eventbrite keyword pages are fuzzy ("bitcoin" finds a pet-store
      // protest): a Business-source row has to read like a business event.
      if (src.cat === "Business") list = list.filter((e) => BIZ_RE.test(e.name + " " + (e.desc || "")) && !BIZ_SPAM.test(e.name));
      for (const e of list) {
        // "November Board Meeting" means nothing without whose board it is
        if (src.civic) {
          const short = src.name.replace(/ (Community Council|Association)$/, "");
          if (!e.name.toLowerCase().includes(short.split(/[ -]/)[0].toLowerCase())) e.name = `${short}: ${e.name}`;
        }
        const kind = e.support || supportKind(e.name);
        if (kind) e.support = kind;
        else delete e.support;
        // "… - Zoom only" listed at the venue's address isn't somewhere to walk in
        if (/\b(?:zoom|online|virtual)[- ]only\b/i.test(e.name)) e.fmt = "online";
      }
      if (src.supportOnly) list = list.filter((e) => e.support);
      events = events.concat(list);
      sources.push({ name: src.name, count: list.length, ok: true, ...(r.value.backup ? { backup: r.value.backup } : {}) });
    } else {
      sources.push({ name: src.name, count: 0, ok: false, error: String(r.reason && r.reason.message || r.reason || "Unavailable") });
    }
  });

  // Cross-site buzz, counted before duplicates go: the same show on a venue
  // calendar AND Meetup AND Eventbrite is a show people are passing around.
  // Venue calendars count as one site — "Family Storytime" at three library
  // systems is a common program name, not buzz — and the start hour has to
  // match so two different trivia nights don't vouch for each other.
  const siteOf = (e) => /^meetup/i.test(e.source) ? "meetup" : /^eventbrite/i.test(e.source) ? "eventbrite" : "venue";
  const buzzKey = (e) => repeatName(e.name) + "|" + e.date + "|" + String(e.time).slice(0, 2);
  const buzzSites = new Map();
  for (const e of events) {
    const k = buzzKey(e);
    if (!buzzSites.has(k)) buzzSites.set(k, new Set());
    buzzSites.get(k).add(siteOf(e));
  }

  // A venue's own calendar beats aggregators: drop Meetup/Eventbrite rows at
  // venues we already pull directly — organizers leave stale times on
  // aggregators (found live: Eventbrite said 6 PM, Malcolm Yards said 10 AM).
  const venueKey = (s) => String(s || "").toLowerCase().replace(/\bmn\b/g, "minnesota")
    .replace(/\b(the|at|market|taproom|co|company|of)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const directKeys = SOURCES
    .filter((s) => s.base || s.type === "cabooze" || s.type === "firstave" || s.type === "standing")
    .map((s) => venueKey(s.loc || s.name))
    .filter((k) => k.length > 4);
  // also protect sister-venue names pulled under First Avenue
  for (const v of Object.values(FIRSTAVE_VENUE_MAP)) {
    const k = venueKey(v.loc);
    if (k.length > 4) directKeys.push(k);
  }
  directKeys.push(venueKey("The Cabooze"), venueKey("Tapestry Folkdance Center"));
  events = events.filter((e) => {
    if (!/^(meetup|eventbrite)/i.test(e.source)) return true;
    const k = venueKey(e.loc);
    if (k.length < 6) return true;
    return !directKeys.some((d) => k.includes(d) || d.includes(k));
  });

  // de-dupe (same title+date+venue) and sort by soonest
  const seen = new Set();
  events = events
    .filter((e) => {
      const k = e.name.toLowerCase().replace(/\W+/g, " ").trim() + "|" + e.date + "|" + e.time;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  // Drop-in programs run on repeat all day (Como Zoo lists "Zookeeper Talk" up
  // to 6x daily), which buried every other venue in a day's list. Keep the first
  // few showings so the day is still browsable and the program is still findable.
  const perDay = new Map();
  events = events.filter((e) => {
    const k = e.source + "|" + e.name.toLowerCase().replace(/\W+/g, " ").trim() + "|" + e.date;
    const n = (perDay.get(k) || 0) + 1;
    perDay.set(k, n);
    return n <= 3;
  });

  // Midnight "all day" fundraisers / multi-week campaigns aren't something to go do at 12:00 AM
  events = events.filter((e) => e.time !== "00:00" && e.time !== "0:00");

  // Flag standing programs so the front-end can offer "hide daily repeats" —
  // Como Zoo's 9 recurring animal talks otherwise are most of Kids & family.
  const runCount = new Map();
  const seriesKey = (e) => e.source + "|" + repeatName(e.name);
  for (const e of events) runCount.set(seriesKey(e), (runCount.get(seriesKey(e)) || 0) + 1);
  for (const e of events) if (runCount.get(seriesKey(e)) >= 8) e.series = true;

  const dayKeyOf = (e) => seriesKey(e) + "|" + e.date;
  const sameDay = new Map();
  for (const e of events) sameDay.set(dayKeyOf(e), (sameDay.get(dayKeyOf(e)) || 0) + 1);
  for (const e of events) {
    const buzz = buzzSites.get(buzzKey(e));
    Object.assign(e, popularity(e, runCount.get(seriesKey(e)), sameDay.get(dayKeyOf(e)), buzz ? buzz.size : 1));
  }

  await addWeather(events);

  // A cold fan-out takes ~20s. Serve the edge copy for 30 min and keep handing
  // it out (while it refreshes in the background) for up to 2 days, so almost
  // nobody ever waits on the cold path.
  res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=172800");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).json({ updated: new Date().toISOString(), sources, events });
};

// for scripts/backup-blocked.cjs
module.exports.SOURCES = SOURCES;
module.exports.readSource = readSource;
