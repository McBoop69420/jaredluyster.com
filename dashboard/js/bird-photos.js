// Photos of each bird of the day, for js/board.js to go through: file names on
// Wikimedia Commons, picked by eye. The board looks up each one's address and credit.
(function (root) {
  'use strict';

  const BirdPhotos = {
    "Northern cardinal": [
      "20231227 northern cardinal casa PD104889.jpg",
      "Female northern cardinal in Central Park (86755).jpg",
      "20231221 northern cardinal casa PD104379.jpg",
      "Northern cardinal (50911).jpg",
      "Northern cardinal in CP (02003).jpg",
      "Northern cardinal female in CP (02035).jpg",
      "20240327 female northern cardinal casa PD206238.jpg"
    ],
    "Blue jay": [
      "20231108 blue jay goodwin dock PND09000.jpg",
      "Blue jay fledgling (53513).jpg",
      "Blue jay with food in BBG (32675).jpg",
      "20261101 blue jay casa PD07879.jpg",
      "Blue jay in Central Park (81417).jpg",
      "20231108 blue jay goodwin dock PND08988.jpg",
      "Blue Jay 2010-05-09.jpg"
    ],
    "Carolina chickadee": [
      "Carolina Chickadee (45447990632).jpg",
      "Carolina Chickadee - 27368719479.jpg",
      "Carolina chickadee patuxent research refuge north tract 5.25.24DSC 6472-topaz-denoiseraw-sharpen.jpg",
      "Carolina Chickadee - 24286750987.jpg",
      "Carolina Chickadee South Llano River State Park Llano TX 2018-02-24 16-33-51 (25712379377).jpg",
      "Carolina chickadee bombay hook 4.24.22 DSC 0505.jpg",
      "Carolina Chickadee Poecile carolinensis.jpg"
    ],
    "Tufted titmouse": [
      "Tufted titmouse (84917).jpg",
      "20231212 tufted titmouse casa PD102603.jpg",
      "20260409 tufted titmouse wood parcel PD03512.jpg",
      "Tufted titmouse (41324).jpg",
      "Tufted titmouse (33712).jpg",
      "Tufted titmouse (90309).jpg",
      "Tufted titmouse in Central Park (15535).jpg"
    ],
    "White-breasted nuthatch": [
      "White-breasted nuthatch (26471).jpg",
      "20240115 white breasted nuthatch casa PD109329.jpg",
      "20250226 white breasted nuthatch cedar hill cemetery PD209428.jpg",
      "White-breasted nuthatch (26397).jpg",
      "White-breasted nuthatch (33625)2.jpg",
      "20241023 white breasted nuthatch hockanum reservoir PD209975 2.jpg",
      "White-breasted nuthatch with prey in Prospect Park (70329).jpg"
    ],
    "Carolina wren": [
      "Carolina wren (14391).jpg",
      "20240619 carolina wren south meadows PD201410.jpg",
      "Carolina wren (03367).jpg",
      "Carolina wren on fence.jpg",
      "Carolina Wren Thryothorus ludovicianus (24158582538).jpg",
      "Carolina wren in tree.jpg",
      "Carolina Wren (8014016546).jpg"
    ],
    "American robin": [
      "American robin (71307).jpg",
      "20260505 american robin cedar hill cemetery PD09924.jpg",
      "American robin squeaking (30126).jpg",
      "20240628 juvenile american robin south meadows PD202727.jpg",
      "American Robin 13122026.jpg",
      "20240627 juvenile american robin south meadows PD202566.jpg"
    ],
    "Eastern bluebird": [
      "Eastern Bluebird MD1.jpg",
      "20250518 eastern bluebird bafflin audubon PD201841.jpg",
      "20241201 eastern bluebird bolton notch sp PD205475.jpg",
      "20250511 eastern bluebird pleasant valley PD209892.jpg",
      "20250511 eastern bluebird pleasant valley PD209871.jpg",
      "20250511 eastern bluebird pleasant valley PD209915.jpg",
      "20250517 eastern bluebird longo farms PD201625.jpg"
    ],
    "Mourning dove": [
      "Mourning dove perched (61179).jpg",
      "Mourning dove camouflage (76255).jpg",
      "20240525 mourning dove major donnelly park PD206328.jpg",
      "20260414 mourning dove wethersfield cove PD04534.jpg",
      "20241102 mourning dove hockanum river linear trail PD201357.jpg",
      "20240327 mourning dove casa PD206232.jpg",
      "20240405 mourning dove casa PD207114.jpg"
    ],
    "Downy woodpecker": [
      "Downy Woodpecker (male) (44895343544).jpg",
      "Downy woodpecker in PP (90879).jpg",
      "Downy woodpecker in GWC (33941).jpg",
      "20240325 downy woodpecker earle park PD206048.jpg",
      "20241022 downy woodpecker hockanum reservoir PD209552 2.jpg",
      "20240824 downy woodpecker mclean wildlife refuge PD201625.jpg",
      "20241230 downy woodpecker hockanum reservoir PD209342 1.jpg"
    ],
    "Hairy woodpecker": [
      "Hairy Woodpecker, Juvenile; Picoides Villosus.JPG",
      "Hairy woodpecker (53583519815).jpg",
      "Hairy woodpecker (26710652006).jpg",
      "Hairy woodpecker (53582241807).jpg",
      "Hairy Woodpecker (23063505989).jpg",
      "Hairy Woodpecker (Picoides villosus) (20357863681).jpg",
      "Hairy Woodpecker Creating a Cavity (30595349590).jpg"
    ],
    "Red-bellied woodpecker": [
      "Red-bellied woodpecker (84383).jpg",
      "20250422 red bellied woodpecker keeney cove PD206707.jpg",
      "Red-bellied woodpecker in PP (30991).jpg",
      "Red-bellied Woodpecker with peanut halves.jpg",
      "20241018 red bellied woodpecker hockanum reservoir PD209168.jpg",
      "Red-bellied woodpecker in Central Park (30098).jpg",
      "Edit red-bellied woodpecker fort matanzas 4.16.19 DSC 0111.jpg"
    ],
    "Pileated woodpecker": [
      "Dryocopus pileatus (Pileated Woodpecker) 25.jpg",
      "Pileated woodpecker old annapolis road DSC 5976-topaz-denoiseraw-sharpen.jpg",
      "Dryocopus pileatus (Pileated Woodpecker) 17.jpg",
      "Pileated Woodpecker (677665722).jpg",
      "Pileated Woodpecker (Dryocopus pileatus) (25691081134).jpg"
    ],
    "Northern flicker": [
      "Northern flicker (33729).jpg",
      "Northern flicker on Seedskadee National Wildlife Refuge (41544993642).jpg",
      "Northern Flicker (7385409026).jpg",
      "20250513 northern flicker cedar hill cemetery PD200057.jpg",
      "Northern Flicker in Prospect Park.jpg",
      "Northern flicker (Colaptes auratus chrysocaulosus) female.JPG",
      "20240804 northern flicker old south cemetery PD208979 1.jpg"
    ],
    "American goldfinch": [
      "American goldfinch eating an insect (42930).jpg",
      "20250808 american goldfinch pleasant valley PD204118.jpg",
      "20260421 american goldfinch matthaei botanical gardens PD06269.jpg",
      "20260915 american goldfinch casa PD08657.jpg",
      "20260915 american goldfinch casa PD08515-2.jpg",
      "20240718 american goldfinch pleasant valley PD206284 02.jpg",
      "20240905 american goldfinch south meadows PD202855.jpg"
    ],
    "House finch": [
      "House Finch (m) (50660214338).jpg",
      "House finch (33687)2.jpg",
      "20250917 house finch eating dogwood drupe casa PD209643.jpg",
      "20261005 house finch casa PD03205.jpg",
      "20251002 house finch casa PD202563.jpg",
      "20261002 house finch casa PD02945.jpg"
    ],
    "House sparrow": [
      "House sparrow male in Prospect Park (53532).jpg",
      "House Sparrow (Passer domesticus) in Nepal by kiran.jpg",
      "House sparrow feeding behaviour.jpg",
      "House Sparrow, England - May 09.jpg",
      "House Sparrow in Bakkhali September 2025 by Tisha Mukherjee 03.jpg",
      "House sparrow mother and chicks (30608).jpg",
      "031 Male House sparrow standing on flowering Wisteria near Lake Geneva Photo by Giles Laurent.jpg"
    ],
    "Song sparrow": [
      "Song sparrow in Prospect Park (93031).jpg",
      "Song Sparrow.jpg",
      "20241009 song sparrow point meadows PD208089.jpg",
      "20240227 song sparrow goodwin dock PD200411.jpg",
      "20250525 song sparrow vibert road PD202658.jpg",
      "20250116 song sparrow hockanum reservoir PD202536.jpg",
      "20241231 song sparrow windsor locks canal state park PD209601.jpg"
    ],
    "Eastern towhee": [
      "20241004 eastern towhee pleasant valley PD207764.jpg",
      "20241004 eastern towhee pleasant valley PD207829.jpg",
      "Eastern towhee female in CP (43234).jpg",
      "20241004 eastern towhee pleasant valley PD207841.jpg",
      "20241004 eastern towhee pleasant valley PD207789.jpg",
      "20260831 eastern towhee pleasant valley wildlife sanctuary PD06912.jpg"
    ],
    "Northern mockingbird": [
      "Northern mockingbird (Mimus polyglottos orpheus) Cu.JPG",
      "Northern mockingbird in Green-Wood Cemetery (55669).jpg",
      "Northern mockingbird (Mimus polyglottos orpheus) wing flash.JPG",
      "20260517 northern mockingbird south meadows PD02087.jpg",
      "20260508 northern mockingbird bafflin audubon PD00253.jpg",
      "20240706 juvenile northern mockingbird old south cemetery PD203982 08.jpg",
      "20231012 northern mockingbird south meadows PND06769.jpg"
    ],
    "Common starling": [
      "Common starling (Sturnus vulgaris) breeding male Marken.jpg",
      "Common Starling (Sturnus vulgaris) Leek Wootton.jpg",
      "Sturnus vulgaris - Common Starling 06.jpg",
      "Common starling (Sturnus vulgaris) non breeding Drenthe 2.jpg",
      "Common starling (Sturnus vulgaris) non breeding Drenthe.jpg",
      "Common Starling in Wormwood Scrubs Park in spring 2013.JPG",
      "Sturnus vulgaris (Common Starling) - 20150801 17h07 (10634).jpg"
    ],
    "American crow": [
      "American crow in Marine Park (02333).jpg",
      "20240204 american crow 646 PD204773.jpg",
      "PD106514-ARW american crow scavenges discarded christmas cookie from trash.jpg",
      "American Crow, Crystal Springs Rhododendron Garden, 201803 DSC0100.jpg",
      "American Crow (22787763607).jpg",
      "American crow.JPG"
    ],
    "Cedar waxwing": [
      "Cedar waxwing in Green-Wood Cemetery (55650).jpg",
      "Cedar waxwing in pokeweed (10132).jpg",
      "20250914 cedar waxwing casa208892.jpg",
      "20240629 cedar waxwing gay city PD203316 14.jpg",
      "Cedar waxwing eating a mulberry (12175).jpg",
      "20260830 cedar waxwing hammonasset beach sp PD06458.jpg",
      "20240629 cedar waxwing gay city PD203316 09.jpg"
    ],
    "Eastern meadowlark": [
      "Eastern meadowlark Lani's Patch Harford County 5.26.21 DSC 2807.jpg",
      "Eastern meadowlark in CP (60236).jpg",
      "Eastern meadowlark (Sturnella magna mexicana) Orange Walk.jpg",
      "Sturnella magna (Eastern Meadowlark) 47.jpg",
      "Eastern Meadowlark (8451131975).jpg",
      "Eastern Meadowlark. Sturnella magna - Flickr - gailhampshire.jpg",
      "Eastern meadowlark Lani's Patch Harford County 5.26.21 DSC 2866.jpg"
    ],
    "Killdeer": [
      "Killdeer (20453).jpg",
      "Killdeer (Charadrius vociferus ternominatus) chest.JPG",
      "20260421 killdeer matthaei botanical garden PD06437.jpg",
      "Killdeer (Charadrius vociferus ternominatus).JPG",
      "Killdeer chick on Sherwood Island (72077).jpg",
      "20250321 killdeer hammonasset beach sp PD202810.jpg",
      "Nesting killdeer.JPG"
    ],
    "Belted kingfisher": [
      "Belted Kingfisher (male) (26989665245).jpg",
      "Belted Kingfisher over the pond near the Audubon Center.jpg",
      "Belted kingfisher in flight.jpg",
      "Belted Kingfisher (Megaceryle alcyon) in flight (3972952156) (cropped).jpg",
      "Belted Kingfisher - 31548049017.jpg",
      "Belted Kingfisher (45622169824).jpg"
    ],
    "Great blue heron": [
      "20240531 great blue heron wethersfield cove PD207953.jpg",
      "Great Blue Heron 0887.jpg",
      "Great Blue Heron (Ardea herodias), hunting.jpg",
      "Great blue heron eating a snake (94629).jpg",
      "20250603 great blue heron wood parcel PD204499.jpg",
      "Great blue heron in GWC (21718).jpg",
      "20260424 great blue heron ford lake PD07446.jpg"
    ],
    "Canada goose": [
      "20231208 canada goose goodwin dock PD101660.jpg",
      "Canada Goose (Branta canadensis) with goslings.JPG",
      "Canada goose (Branta canadensis) in flight.jpg",
      "20240727 canada goose beaver brook open space PD207974.jpg",
      "20240531 canada goose wethersfield cove PD207602.jpg",
      "Canada Goose Flock in Huntsville 11.jpg"
    ],
    "Mallard": [
      "Male mallard duck 2.jpg",
      "Mallard (Anas platyrhynchos) chick Denmark.jpg",
      "Female Mallard Swimming.jpg",
      "Mallard (Anas platyrhynchos) 02.jpg",
      "Red-eared sliders and Mallard in Golden Gate Park 1.jpg",
      "Male mallard (13).jpg",
      "20260414 mallard drake wethersfield cove high key PD04435.jpg"
    ],
    "Wild turkey": [
      "Male wild turkey (Meleagris gallopavo) strutting.jpg",
      "Wild Turkey (25473218982).jpg",
      "20260428 tom wild turkey matthaei botanical gardens PD08952.jpg",
      "Wild turkey - Lynde Shores.jpg",
      "Wild turkey crossing the road by Trustom Pond (12584).jpg"
    ],
    "Red-tailed hawk": [
      "Red-tailed hawk on power pole-2033.jpg",
      "Red-tailed hawk (44371).jpg",
      "20250101 red tailed hawk with squirrel hockanum river PD200023.jpg",
      "20240915 red tailed hawk north meadow lane PD205096.jpg",
      "Red-tailed hawk in Central Park (24796).jpg",
      "20250119 red tailed hawk hockanum river linear trail PD203262.jpg",
      "20250720 red tailed hawk casa PD200492.jpg"
    ],
    "Red-shouldered hawk": [
      "20240908 red shouldered hawk south meadows PD203015.jpg",
      "20241109 red shouldered hawk gay city PD202852.jpg",
      "Red-shouldered hawk immature blandair 5.9.20 Red-shouldered hawk edit blandair 5.9.2020 DSC 8986.jpg",
      "Red-Shouldered Hawk - Flickr - Kevin M. Gill.jpg",
      "Red-shouldered Hawk in Flight - Flickr - Andy Morffew.jpg",
      "Red-shouldered hawk font hill 2.16.19 DSC 0066.jpg",
      "Red-shouldered hawk centennial 1.17.18 red shouldered hawk centennial side.jpg"
    ],
    "Cooper's hawk": [
      "Cooper's hawk.jpg",
      "Cooper's hawk in Prospect Park (22502).jpg",
      "Juvenile Cooper's Hawk- Accipiter cooperii.jpg",
      "Cooper's Hawk, juvenile, Pennsylvania (29864172576).jpg",
      "Cooper's Hawk Las Cruces NM.jpg",
      "Cooper's hawk (51591561267).jpg",
      "Cooper's Hawk 20251221.jpg"
    ],
    "American kestrel": [
      "American kestrel (Falco sparverius cinnamominus) male Leona Amarga.jpg",
      "American kestrel (Falco sparverius).jpg",
      "American Kestrel R1 0999.jpg",
      "American Kestrel RWD1.jpg",
      "American Kestrel - Flickr - GregTheBusker.jpg",
      "American kestrel (22625440596).jpg",
      "American Kestrel. Falco sparverius sparveroides - Flickr - gailhampshire.jpg"
    ],
    "Turkey vulture": [
      "Turkey vulture (Cathartes aura) in flight.JPG",
      "Chilean turkey vulture (Cathartes aura jota) in flight Maipo.jpg",
      "Turkey Vulture Cathartes aura - Flickr - gailhampshire.jpg",
      "Turkey vulture turkey vulture bombay hook 8.9.18 DSC 0626.jpg",
      "Turkey Vulture Cathartes aura - Flickr - gailhampshire (1).jpg",
      "Turkey Vulture Cathartes aura Parc Omega Quebec 2468.jpg"
    ],
    "Black vulture": [
      "Black vulture (Coragyps atratus) head.JPG",
      "Coragyps atratus brasiliensis Black vulture Belém 01.jpg",
      "Black vulture with a squirrel (80206).jpg",
      "Black vulture (Coragyps atratus brasiliensis) Peten.jpg",
      "Black vulture in Cartagena 03.jpg",
      "Black vulture in Cartagena 04.jpg"
    ],
    "Great horned owl": [
      "004 Great horned owl under a Pink Ipê tree in Encontro das Águas State Park Photo by Giles Laurent.jpg",
      "Bubo, Lindsay's Great Horned Owl .jpg",
      "Young Great Horned Owl Siblings - 49732882571.jpg",
      "Great Horned Owl (51174670802).jpg",
      "A great horned owl hunting behind seasonal housing (51499613152).jpg",
      "Juvenile Great Horned Owl 2 (49936933397).jpg",
      "20260808 great horned owl cedar hill cemetery PD03701.jpg"
    ],
    "Barred owl": [
      "Barred Owl forest canopy Seattle Washington 2026.jpg",
      "Barred owl monocacy battlefield, mckee-beshers 3.24.19 barred owl.jpg",
      "Barred Owl (8387078939).jpg",
      "Barred Owl (16022579448).jpg",
      "Juvenile barred owl.jpg",
      "Barred owl (24570602270).jpg"
    ],
    "Eastern screech owl": [
      "Eastern Screech Owl (30621633184).jpg",
      "Eastern screech owl (44327).jpg",
      "Eastern Screech-Owl.jpg",
      "Eastern Screech Owl (28484271640).jpg",
      "Eastern Screech Owl (31443077955).jpg",
      "McCall's Eastern screech owl (46719581142).jpg"
    ],
    "Bald eagle": [
      "Bald Eagle Head sq.jpg",
      "Bald eagle at the Hawk Conservancy Trust 2-2.jpg",
      "Bald eagle in Alaska 2016-3.jpg",
      "20240905 bald eagle south meadows PD202813.jpg",
      "20241018 bald eagle hockanum river linear trail PD209061.jpg",
      "Bald eagle in a nosedive.jpg",
      "Juvenile Bald Eagle (head).jpg"
    ],
    "Dark-eyed junco": [
      "Dark-eyed junco (21840).jpg",
      "20261115 dark eyed junco cedar hill cemetery PD08309.jpg",
      "Dark-eyed junco (70646).jpg",
      "Dark-eyed junco - Red-backed race (Junco hyemalis dorsalis) Las Cruces, New Mexico, USA.jpg",
      "20231108 dark eyed junco south meadows PND08960.jpg",
      "Dark eyed junco.jpg",
      "20240111 dark eyed junco casa PD108472.jpg"
    ],
    "White-throated sparrow": [
      "White-throated sparrow in CP close up (02081).jpg",
      "White-throated sparrow (94058)2.jpg",
      "20261025 white throated sparrow casa PD05805-2.jpg",
      "20241004 white throated sparrow pleasant valley PD207849.jpg",
      "White-throated sparrow in CP (65799).jpg",
      "White-throated sparrow, Central Park, Manhattan, New York.jpg",
      "20231204 white throated sparrow south meadows PD101289 1top.jpg"
    ],
    "White-crowned sparrow": [
      "White-crowned-Sparrow.jpg",
      "White-crowned sparrow (Zonotrichia leucophrys oriantha) Yoho.jpg",
      "White Crowned Sparrow (8711812589).jpg",
      "White-crowned Sparrow in Ohio.jpg",
      "White-crowned Sparrow (juvenile).jpg",
      "20251014 white crowned sparrow matthei botanical garden PD204409.jpg",
      "A white-crowned sparrow (3ef5b130-7253-4004-893c-0f70ac493c93).jpg"
    ],
    "Yellow-bellied sapsucker": [
      "Yellow-bellied sapsucker in CP (40484).jpg",
      "Yellow-bellied sapsucker (Sphyrapicus varius) juvenile.JPG",
      "Yellow-bellied sapsucker (Sphyrapicus varius) female.JPG",
      "Yellow-bellied sapsucker juvenile (85692).jpg",
      "Yellow-bellied sapsucker in CP (40456).jpg",
      "20240726 juvenile yellow bellied sapsucker pleasant valley PD207779 01.jpg"
    ],
    "Yellow-rumped warbler": [
      "Yellow-rumped warbler singing (41612).jpg",
      "Yellow-rumped warbler (53768).jpg",
      "20260416 yellow rumped warbler cedar hill cemetery PD05691.jpg",
      "Yellow-rumped warbler (23230).jpg",
      "20241023 yellow rumped warbler hockanum reservoir PD209886.jpg",
      "20241017 yellow rumped warbler south meadows PD208929.jpg",
      "20260415 yellow rumped warbler cedar hill cemetery PD05307.jpg"
    ],
    "Golden-crowned kinglet": [
      "Golden-Crowned Kinglet EBFNWR.jpg",
      "Golden-crowned kinglet (01884).jpg",
      "Golden-crowned kinglet at JBWR (11886).jpg",
      "Golden-crowned kinglet at JBWR (11835).jpg",
      "Golden-crowned kinglet at a banding station (90437).jpg",
      "Golden-crowned kinglet at JBWR (11884).jpg"
    ],
    "Brown creeper": [
      "Brown Creeper (25769981233).jpg",
      "Brown Creeper 6097.jpg",
      "Brown Creeper - 47465547982.jpg",
      "Brown Creeper.jpg",
      "Brown creeper 6186.jpg",
      "Brown creeper at a banding station (90455).jpg",
      "Brown creeper - 51371366899.jpg"
    ],
    "Hooded merganser": [
      "Hooded merganser male in Central Park (95790).jpg",
      "Hooded merganser female in CP (40678).jpg",
      "Hooded merganser in Central Park (31056).jpg",
      "Hooded merganser female in CP (02185).jpg",
      "Hooded merganser male in Central Park (95653).jpg",
      "Lophodytes cucullatus (Hooded Merganser - Kappensäger) - Weltvogelpark Walsrode 2012-01.jpg",
      "Hooded merganser female in CP (40676).jpg"
    ],
    "Sandhill crane": [
      "Sandhill crane in flight over Llano Seco.jpg",
      "20260423 sandhill crane matthaei botanical gardens PD07100 1.jpg",
      "20260423 sandhill crane matthaei botanical gardens PD07100.jpg",
      "20260423 sandhill crane matthaei botanical gardens PD07091.jpg",
      "20260423 sandhill crane matthaei botanical gardens PD07060.jpg",
      "20260428 sandhill crane matthaei botanical gardens PD09057.jpg"
    ],
    "American woodcock": [
      "American woodcock (95252).jpg",
      "American Woodcock - 15828896948.jpg",
      "American woodcock in Bryant Park (54062).jpg",
      "American Woodcock (33268914236).jpg",
      "American woodcock bryant part lozup 14.jpg",
      "WW American Woodcock TMS.jpg",
      "American Woodcock (33181774361).jpg"
    ],
    "Red-winged blackbird": [
      "Red-winged blackbird singing (94019).jpg",
      "Male Red-winged blackbird (Agelaius phoeniceus) John Heinz National Wildlife Refuge, Philadelphia, Pennsylvania, United States.jpg",
      "20260424 red winged blackbird ford lake PD07304.jpg",
      "20250509 red winged blackbird major donnelly park2 PD209273.jpg",
      "20250705 red winged blackbird canoe meadows PD207691.jpg",
      "20250406 red winged blackbird beaver brook open space PD204356.jpg",
      "20260423 red winged blackbird ford lake PD06775.jpg"
    ],
    "Common grackle": [
      "Common grackle in PP (36732).jpg",
      "20250406 common grackle beaver brook open space PD204342 2.jpg",
      "Common grackle (60622).jpg",
      "20240407 common grackle south meadows PD207362.jpg",
      "20240516 hr common grackle keeney cove PD204686.jpg",
      "20260416 common grackle wethersfield cove PD05521.jpg",
      "20260330 common grackle beaver brook open space PD01587.jpg"
    ],
    "Tree swallow": [
      "Tree swallow in JBWR (25579).jpg",
      "20240506 tree swallow keeney cove PD203302.jpg",
      "20240429 tree swallow keeney cove PD201834.jpg",
      "20260422 tree swallow matthaei botanical gardens PD06681.jpg",
      "20240501 tree swallow keeney cove PD202549.jpg",
      "20250419 tree swallow keeney cove PD206343.jpg",
      "20240506 tree swallow keeney cove PD203442.jpg"
    ],
    "Eastern phoebe": [
      "20240527 eastern phoebe south meadows PD206640.jpg",
      "20250417 eastern phoebe south meadows PD205842.jpg",
      "20241001 eastern phoebe south meadows PD207377.jpg",
      "20230909 eastern phoebe pleasant valley PND02927-.jpg",
      "20241001 eastern phoebe south meadows PD207396.jpg",
      "20250511 eastern phoebe pleasant valley PD209721.jpg",
      "20250725 eastern phoebe pleasant valley PD201697.jpg"
    ],
    "Brown thrasher": [
      "Brown thrasher in CP (02147).jpg",
      "Brown thrasher (32704).jpg",
      "Brown thrasher in CP (01955).jpg",
      "Brown thrasher in CP (01873).jpg",
      "Brown thrasher in CP (02102).jpg",
      "Brown thrasher in CP (01862).jpg"
    ],
    "Chipping sparrow": [
      "Chipping Sparrow in Greenwood Cemetery.jpg",
      "Chipping sparrow (05555).jpg",
      "Chipping sparrow (26490).jpg",
      "20240626 chipping sparrow pleasant valley PD202341.jpg",
      "Chipping sparrow in GWC (71122).jpg",
      "Chipping sparrow in GWC (33922).jpg",
      "Chipping sparrow on a fence (02105).jpg"
    ],
    "Barn swallow": [
      "20260508 barn swallow bafflin audubon PD00191.jpg",
      "Barn Swallow in Baruipur January 2024 by Tisha Mukherjee 01.jpg",
      "Barn swallow (feeding) at Tennōji Park in Osaka, June 2016.jpg",
      "Barn Swallow in Bakkhali January 2025 by Tisha Mukherjee 02.jpg",
      "Barn Swallow in Bakkhali September 2024 by Tisha Mukherjee 01.jpg",
      "Barn swallow (young bird) at Tennōji Park in Osaka, June 2016 III.jpg",
      "Barn Swallow in Baruipur December 2024 by Tisha Mukherjee 01.jpg"
    ],
    "Purple martin": [
      "20260620 purple martin iroquoi nwr PD08840.jpg",
      "20260620 purple martin iroquoi nwr PD08823.jpg",
      "20260620 purple martin iroquoi nwr PD08616.jpg",
      "20260620 purple martin iroquoi nwr PD08722.jpg",
      "Purple martin in flight (30977).jpg",
      "20260620 purple martin iroquoi nwr PD08862.jpg",
      "20260620 purple martin iroquoi nwr PD08771.jpg"
    ],
    "Chimney swift": [
      "Chimney swift.jpg",
      "Chimney Swift (492597756).jpg",
      "Chimney Swift (26351939181).jpg",
      "Chimney Swift (Chaetura pelagica) (14568670961).jpg",
      "Chimney swift (26442695023).jpg",
      "Chimney swift (29593166894).jpg"
    ],
    "Ruby-throated hummingbird": [
      "20240707 ruby throated hummingbird bafflin sanctuary PD204642 19.jpg",
      "Juvenile Male Ruby-throated Hummingbird.jpg",
      "20240707 ruby throated hummingbird bafflin sanctuary PD204642 37.jpg",
      "Ruby-throated hummingbird (Archilochus colubris) female Palopo.jpg",
      "20240707 ruby throated hummingbird bafflin sanctuary PD204642 09.jpg",
      "20250813 ruby throated hummingbird pleasant valley PD204983.jpg",
      "20250813 ruby throated hummingbird pleasant valley PD204954.jpg"
    ],
    "Green heron": [
      "Green heron in PP (14296).jpg",
      "Green heron (32584).jpg",
      "20250730 green heron wood parcel PD202847.jpg",
      "20240810 green heron wood parcel PD209927.jpg",
      "20250901 green heron keeney cove PD206547.jpg",
      "20240817 green heron wood parcel PD200760.jpg",
      "20250831 green heron keeney cove PD206405.jpg"
    ],
    "Common yellowthroat": [
      "20230613 common yellowthroat pleasant valley PD27274.jpg",
      "20260624 common yellowthroat pleasant valley wildlife sanctuary PD09064 1.jpg",
      "20241002 common yellowthroat south meadows PD207512.jpg",
      "20250910 common yellowthroat pleasant valley PD208058.jpg",
      "20240927 common yellowthroat keeney cove PD206618.jpg",
      "20260624 common yellowthroat pleasant valley wildlife sanctuary PD09001.jpg",
      "20241001 common yellowthroat south meadows PD207463.jpg"
    ],
    "Yellow warbler": [
      "Yellow warbler (82905).jpg",
      "20260606 northern yellow warbler pleasant valley wildlife sanctuary PD06204.jpg",
      "A male Yellow warbler (Setophaga petechia) at the John Heinz National Wildlife Refuge, Philadelphia, PA, USA.png",
      "20260606 northern yellow warbler pleasant valley wildlife sanctuary PD06232.jpg",
      "20240504 20240504 yellow warbler pleasant valley PD203188.jpg",
      "20240504 yellow warbler pleasant valley PD203041.jpg",
      "20180808-Yellow Warbler at Santiago Island.jpg"
    ],
    "Rose-breasted grosbeak": [
      "Rose-breasted grosbeak backyard parents 4.29.18 DSC 0058.jpg",
      "Rose-breasted Grosbeak, Cave Creek ranch, Portal AZ, May 8, 2008 (1st individual) (6708921649).jpg",
      "Rose-breasted Grosbeak (female) (46895940235).jpg",
      "Rose-breasted Grosbeak (male) Sabine Woods TX 2018-04-21 12-23-30 (27103163397).jpg",
      "Pheucticus ludovicianus Picogordo degollado Rose-breasted Grosbeak (female) (11485621185).jpg",
      "Rose-breasted Grosbeak (33774359423).jpg"
    ],
    "Baltimore oriole": [
      "Baltimore oriole in GWC (51226).jpg",
      "20240618 baltimore oriole south meadows201165.jpg",
      "20240511 male baltimore oriole south meadows PD204233.jpg",
      "Baltimore oriole in GWC (21861).jpg",
      "Baltimore oriole in GWC (21892).jpg",
      "Baltimore Oriole chicks in NY.JPG"
    ],
    "Indigo bunting": [
      "Indigo bunting (30766).jpg",
      "Indigo bunting huntley meadows 7.27.24 indigo bunting huntley meadows 7.27.24 DSC 5715-topaz-denoiseraw.jpg",
      "Indigo bunting huntley meadows 7.27.24 indigo bunting huntley meadows 7.27.24 DSC 5690-topaz-denoiseraw.jpg",
      "Indigo bunting at Smith Oaks Sanctuary, High Island.jpg",
      "Indigo bunting mckee-beshers 7.3.19 edit indigo bunting mckee-beshers 7.3.19 DSC 0666.jpg",
      "Indigo bunting huntley meadows 7.27.24 indigo bunting huntley meadows 7.27.24 DSC 5571-topaz-denoiseraw.jpg",
      "Indigo bunting (80226).jpg"
    ],
    "Eastern kingbird": [
      "Eastern kingbird (21559).jpg",
      "Eastern kingbird on the hunt (56948).jpg",
      "Eastern kingbird (38007).jpg",
      "Eastern kingbird immature (52388).jpg",
      "20250630 eastern kingbird keeney cove PD206287.jpg",
      "Eastern kingbird immature (52400).jpg",
      "Eastern kingbird (Tyrannus tyrannus) Columbia River.jpg"
    ],
    "Great crested flycatcher": [
      "Myiarchus crinitus (Great Crested Flycatcher) 18.jpg",
      "Great Crested Flycatcher (34833593195).jpg",
      "Great Crested Flycatcher (13899406990).jpg",
      "Great-crested Flycatcher.jpg",
      "Great Crested Flycatcher (8666029409).jpg",
      "Great crested flycatcher (Myiarchus crinitus).jpg",
      "Myiarchus crinitus (Great Crested Flycatcher) 42.jpg"
    ],
    "Gray catbird": [
      "Gray catbird watching hawk (42953).jpg",
      "Gray catbird (85315).jpg",
      "20250513 gray catbird casa PD200187.jpg",
      "20230930 gray catbird pleasant valley PND04920 DeepPRIME.jpg",
      "Gray catbird with a berry (16665).jpg",
      "20260924 gray catbird casa PD01138.jpg",
      "20240629 gray catbird gay city PD203224 2.jpg"
    ],
    "Wood thrush": [
      "Wood thrush (91798)2.jpg",
      "Wood Thrush Tex.jpg",
      "Wood Thrush April 2022 Virginia - 52023199742.jpg",
      "Wood thrush (Hylocichla mustelina) Peten.jpg",
      "20250530 wood thrush jb williams PD203994 1.jpg",
      "Wood Thrush at Gaddy Garden - 52031927412.jpg",
      "Wood Thrush (49570423202).jpg"
    ],
    "Scarlet tanager": [
      "Scarlet Tanager (male) Sabine Woods TX 2018-04-21 11-38-38 (40164861340).jpg",
      "Tanager-113.jpg",
      "Scarlet tanager in GWC (50867).jpg",
      "Scarlet Tanager (male) Sabine Woods TX 2018-04-21 12-05-46 (27103173137).jpg",
      "Scarlet Tanager (male) Hooks Wood High Island TX 2018-04-10 10-21-55 (41544984362).jpg",
      "Scarlet Tanager (Piranga olivacea) (9735965127).jpg",
      "20240718 immature scarlet tanager pleasant valley PD206172 02.jpg"
    ],
    "Summer tanager": [
      "Summer tanager (Piranga rubra) male Copan 3.jpg",
      "Summer Tanager male hephzibah.jpg",
      "Summer tanager - 50767602518.jpg",
      "Summer Tanager (7238721312).jpg",
      "Summer tanager - 50768343161.jpg",
      "Summer tanager, Piranga rubra, DSC 2504.jpg"
    ],
    "Red-eyed vireo": [
      "20260921 red eyed vireo casa PD00269.jpg",
      "Red-eyed vireo (35213).jpg",
      "Red-eyed vireo (35215).jpg",
      "Red-eyed vireo with food in Prospect Park (72717).jpg",
      "20260921 red eyed vireo casa PD00251.jpg",
      "20260921 red eyed vireo casa PD00188.jpg"
    ],
    "Yellow-billed cuckoo": [
      "Yellow-billed Cuckoo (Coccyzus americanus) (5822528612) (cropped).jpg",
      "Yellow-billed Cuckoo, Barnegat, New Jersey.jpg",
      "Yellow-billed Cuckoo Smith Oaks TX 2018-04-23 14-55-54-2 (41337229624).jpg",
      "Yellow-billed Cuckoo (34872543002).jpg",
      "Yellow-billed cuckoo (50626792726).jpg",
      "Yellow-billed Cuckoo (29896322466).jpg"
    ],
    "Common nighthawk": [
      "Common nighthawk patterson park 5.13.21 common nighthawk DSC 8417.jpg",
      "Common nighthawk patterson park 5.13.21 common nighthawk DSC 8666.jpg",
      "Common nighthawk patterson park 5.13.21 common nighthawk DSC 8630.jpg",
      "Common nighthawk patterson park 5.13.21 common nighthawk DSC 8449.jpg",
      "Common nighthawk patterson park 5.13.21 common nighthawk DSC 8344.jpg",
      "Common nighthawk patterson park 5.13.21 common nighthawk DSC 8569.jpg"
    ],
    "Dickcissel": [
      "Dickcissel - 51177158843.jpg",
      "Dickcissel (8368315311).jpg",
      "Dickcissel (51237730084).jpg",
      "Dickcissel sixes bridge road carroll county 6.11.23 DSC 4879.jpg",
      "Dickcissel (7165365955).jpg",
      "Dickcissel TX1985 TX 2018-04-24 12-36-33 (28196228508).jpg",
      "Dickcissel (36163998175).jpg"
    ]
  };

  if (typeof module === 'object' && module.exports) module.exports = BirdPhotos;
  else root.BirdPhotos = BirdPhotos;
})(typeof self !== 'undefined' ? self : this);
