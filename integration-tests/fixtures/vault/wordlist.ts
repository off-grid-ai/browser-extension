// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// Passphrase wordlist: 1646 short, common, unambiguous English words (3-8 letters).
//
// Embedded rather than fetched (MV3 forbids remote code, and a passphrase generator must
// work offline). Each word adds log2(1646) = 10.68 bits of entropy.
// One string split at load keeps this file well under the line cap.

const RAW = `
  able about above acid acorn acre actor adapt adobe adore adult again agent agile agree ahead
  aim air aisle alarm album alert algae alien alive alley allow alloy alone along alpha alpine
  alter amaze amber amend ample amuse anchor angel anger angle animal ankle annex answer anvil
  apart apple april apron arch arena argue arise arm armor army aroma arrow art ashen ask
  aspen atlas atom attic audio audit aunt autumn avenue avoid awake award axis baby back bacon
  badge bag bagel bake baker bald ball balloon bamboo banana band banjo bank bar barn baron
  base basin basket batch bath bay beach beacon beam bean bear beard beast bebop bed beef
  beetle begin begun bell below belt bench bend berry best better beyond big bike bill bind
  birch bird bison bite black blade blank blast blaze blend blind bliss block bloom blow blue
  blunt blush board boat body bold bolt bone bonus book boost boot booth border born borrow
  boss bottle bottom bounce bow bowl box boy brain brass brave bread breeze brick bride bridge
  brief bright bring brisk broad brook broom brown brush bubble buck bucket bud buddy budget
  buffet bug bugle build bulb bull bump bunch bunny burst bus bush busy butter cab cabin cable
  cactus cadet cake calm camel camp can canal candle candy canoe canvas canyon cap cape
  captain car card care cargo carol carpet carrot carry cart carve case cash castle cat catch
  cause cave cedar cell chain chair chalk champ chance change chant charm chart chase cheap
  check cheek cheer cheese chef cherry chess chest chew chick chief child chili chimp chin
  chip choir choose chop chord chunk cider cinema circle citrus city civic claim clam clap
  clay clean clerk clever click cliff climb clock close cloth cloud clove clown club clue
  coach coast coat cobra cocoa coconut code coffee coil coin cola cold color comb come comet
  comic common cook cool copper copy coral cord cork corn corner cost cotton couch cough count
  country court cove cover cow cowboy cozy crab crack craft crane crash crate crawl crayon
  cream creek crew crisp crop cross crowd crown crumb crust cry cub cube cup cupid cure curl
  curve cut cycle dad daisy damp dance dare dark dart dash data daughter dawn day deal dear
  debut decal decoy deep deer delta den denim depot depth derby desert desk dial diary dice
  diet dig digit diner dingo dinner dirt disco dish ditch dive diver dock dodge dog doll
  dollar dolly dome donkey donut door dot double dove down dozen draft drag dragon drama draw
  dream dress drift drill drink drop drum dry duck dune dusk dust duty eagle ear early earth
  easel easy eat echo edge eel egg eight elbow elder elm ember emerald empty emu end engine
  enjoy enter envoy epic equal essay ethic even event every exact exam exit eye fable face
  fact fairy faith falcon fall fame family fancy far farm fast feast feather feel fence ferry
  fever few fiber field fifty fig fill film final finch find fine finger finish fire firm fish
  five fix flag flame flash flask flat fleet flint flip float flock flood floor flora flour
  flower flute fly foam focus foggy fold folk follow font food foot forest forge fork fort
  forty forum fossil found four fox frame free fresh friend frog front frost fruit fudge fuel
  fun fungi funny fur gala galaxy game gamma gap garage garden garlic gas gate gauge gecko gem
  genie gentle get ghost giant gift ginger giraffe girl give glad glance glass glide globe
  glove glow glue goal goat gold golf good goose gorge gospel gown grab grace grain grand
  grape graph grass gravy gray great green grid grill grin grip groove group grove grow guard
  guava guess guest guide guild guitar gulf gull gum gumbo gust habit hair half hall hammer
  hand happy harbor hard hare harp hat hatch have haven hawk hazel head heart heat heavy hedge
  helmet help her hero heron hidden high hike hill hinge hint hip hippo hit hobby hold hole
  holly home honest honey hood hook hope horn horse host hot hotel hound hour house hug huge
  human humor hungry hunt hurry husky hut hymn ice icing icon idea igloo image inbox inch
  index ink inlet inner input invite iris iron island item ivory ivy jacket jade jaguar jam
  jar jazz jeans jelly jet jewel jigsaw job jockey jog join joke jolly journal joy judge juice
  jumbo jump jungle juror just kale kayak kebab keen keep kennel kept kettle key kick kid kilt
  kind king kiosk kiss kitchen kite kitten kiwi knee knife knob knot know koala label lace
  ladder lady lake lamb lamp lance land lane lap large laser last latch late laugh lava lawn
  layer lazy lead leaf lean learn left leg lemon lend lens leopard less letter level lever lid
  life lift light like lily lime line linen lion lip list little live liver lizard llama load
  loaf lobby lobster local lock lodge logic long look loose lost lotus loud love low lucky
  lunar lunch lyric macro magic magnet mail main maize make man mango many map maple marble
  march mark market mask mason mat match meadow meal meat medal meet melon melt menu mercy
  merit metal meteor metro middle mild milk mill mimic mind minor mint minute mirror miss mist
  mix mocha model mole mom money monk monkey month moon moose moral more morning mosaic moss
  most motel moth mother motor mouse mouth move much mud muffin mug mule mural museum music
  mustard myth nacho nail name nap napkin narrow navy near neat neck nectar needle nephew
  nerve nest net new next nice nickel night nine ninja noble noise noodle noon normal north
  nose note novel now nugget number nurse nut oak oasis oat obey ocean octave odd odor offer
  often oil old olive omega once one onion opal open opera orange orbit orchid order organ
  other otter ounce out outer oval oven over owl own oxide oyster pace pack pad paddle page
  paint pair pale palm pan panda panel pansy pantry pants paper parade park parrot party pass
  past pasta paste pat patch path patio pause paw pay pea peach peak peanut pear pearl pebble
  pecan pedal pen pencil penny people pepper perch pet piano pick picnic pie piece pier pig
  pile pillow pilot pin pine pink pipe pirate pitch pixel pizza place plain plan plane planet
  plank plant plate play plaza plenty plot plum plus plush pocket poem poet point poke polar
  pole polka pond pony pool poor pop poppy porch port pot potato pouch pour power prairie
  press pretty print prism prize probe proud prune puddle pull pulse puma pump pumpkin punch
  pupil puppy purple push put puzzle pyramid quack quail quake quart queen query quest quick
  quiet quill quilt quiz quota rabbit raccoon rack radar radio raft rag rail rain raise rake
  rally ramp ranch range rank rapid rare rat raven raw razor reach read ready real realm rebel
  recipe red reef relay relic remedy rest rhino rhyme ribbon rice rich ride rider ridge right
  rim ring rink ripe rise river road roar roast robe robin robot rock rocket rod rodeo roll
  roof rookie room rope rose rotor rough round route rover row royal rub ruby rug rugby rule
  ruler rumba run rune rural rush rust sad saddle safari safe saga sage sail salad salmon
  salon salsa salt same sand sat satin sauce sauna save saw say scale scarf scene scent school
  scoop scout scrap screen scroll scrub sea seal seat second see seed seven sew shade shadow
  shake shape share shark sharp shed sheep shelf shell shield shift shine ship shirt shoe
  shoot shop shore short shout shovel show shrub shut shy side siesta sign signal silk silly
  silver simple sing sink sip siren sister sit six size skate sketch skill skip skirt sky
  slate sled sleep slice slide slim slip slope sloth slow small smart smell smile smoke snack
  snail snake snap sneaker snow soap soccer sock sofa soft soil solar solid some son sonar
  song soon sort sound soup south space spade spark sphere spice spider spike spin spine spoon
  sport spot spray spring sprout spruce square squid stable stack staff stage stairs stamp
  stand star start statue stay steam steel stem step stew stick still stir stone stool stop
  store storm story stove straight straw stream street stripe strong studio such sugar suit
  sum summer summit sun sunny supper surf swamp swan sweater sweet swim swing sword syrup
  table taco tail talent tall tame tango tank tape target taste tavern taxi tea teach teacup
  team teapot tear teddy tell temple tempo ten tennis tent test thank thick thin think third
  thirty thorn thread three throne throw thumb thunder ticket tide tie tiger tight tile timber
  time tiny tip tired toast today toe together token told tomato tonic tool top topaz torch
  torn tornado totem touch towel tower town toy track trade trail train tram trap tray treat
  tree trend tribe trick trip trophy trout truck true trumpet trunk trust try tub tube tulip
  tuna tundra tunnel turkey turn turtle tutor twelve twenty twig twin two ultra umbrella uncle
  under union unit unless until upon upper urban use usher valley valve vapor vase vast vault
  velvet vendor venue verse very vest view violet violin visit visor vista vocal voice volcano
  vote voyage wafer waffle wagon wait wake walk wall walnut walrus wand want warm wash watch
  water wave wax wear weasel weaver web wedge weed week weigh well west wet whale what wheat
  wheel when whip whisk whistle white whole wide widget wife wild willow win wind window wing
  winter wipe wire wise wish wizard woke wolf wombat wonder wood wool word work world worm
  worry wrap wrist write wrong yacht yak yard yarn yawn year yeast yellow yes yet yeti yoga
  yogurt yolk young zebra zero zest zinc zip zipper zone zoom
`

export const WORDLIST: readonly string[] = Object.freeze(RAW.split(/\s+/).filter((w) => w !== ''))
