# Spice Court blockout study

Historical study of the retired photographic layout. The current level is the [terrace blockout](terrace-blockout.md).

## What the maps actually do

**Crash.** In Activision’s 2019 reimagining of the CoD4 map, the center around the helicopter lets players cross between routes. The small Courtyard holds B, close to the defending spawn. Beside B, the Lamp Shop links the central street, the courtyard back door and a ladder from the long Alley. Climbing buys a view across several spaces while the plant remains down in the courtyard. One memorable building changes how neighboring spaces play. [Activision’s Crash zone and objective guide](https://blog.activision.com/call-of-duty/2019-12/Modern-Warfare-Tactical-Map-Intel-Crash)

**Terminal.** In Modern Warfare III’s version of the MW2 map, attackers can go from Security through Dining to A in the Upper Lounge. B sits inside the plane behind the emergency exit. From the Hallway a player can see someone cross the Apron toward the plane. The plane wall then hides what happens inside. This separates two pieces of information a two-player team cares about: which way an opponent moved and whether they committed to the plant. [Official Terminal guide, Search & Destroy section](https://www.callofduty.com/guides/multiplayer-maps/call-of-duty-modern-warfare-iii-play-maps-core-multiplayer-map-guide-terminal)

**Blockout process.** Splash Damage’s Castle designers drew how their encounter spaces connected, built the structures and cover with simple solids, then had players try them. Their travel-time targets came from an eight-a-side respawn game. For Spice Court, the relevant scale question is what the bomb carrier can learn and still have time to do with one teammate and one life. [Splash Damage’s Castle blockout retrospective](https://www.splashdamage.com/news/blocktober-dirty-bomb/)

## Questions for the playable graybox

| Space | Geometry to try | What to watch in a two-versus-two round |
| --- | --- | --- |
| A, open yard | Give the carrier a short open crossing to one side of a solid centerpiece. Make the far side reachable from an indoor connector. | After a plant, does the teammate choose a different position depending on which face of the cover the carrier used? |
| B, enclosed workshop | Offset its front and side doors so that a player can see someone enter from mid, then loses sight of the bomb socket. | Can a defender call a crossing accurately and still be fooled by a player doubling back? |
| Mid | Give one playable ledge a framed view of a route. Keep the adjoining site occluded by a full-height wall. | Does a player ever leave the ledge voluntarily to help their teammate finish the round? If the best reply is always to stay there, narrow the opening. |

These are design hypotheses. An unobstructed walk from each spawn establishes connectivity. Opposing players choosing where to commit, switch sites or retake reveal whether the spaces produce different rounds.

## Photographic layout revision

Fourteen pairs of 768 × 432 frames use identical camera origins, headings and a 72° vertical field of view. This catches two failures that the graybox connectivity tests missed. From the gallery landing the old west wall filled the view at standing eye height. From the fountain the old bathhouse displayed three arches backed by a single solid building. Both areas passed a spawn-to-site route test.

| Place | Revision | Consequence at eye height |
| --- | --- | --- |
| Attack gate | A 4.20 m covered passage cuts through the old spawn-facing shop. Two side approaches run outside it. | The fountain gives the middle exit a visible destination from spawn. |
| Souk | Recess the shopfront behind two open bays. The post line sits along the existing street. | A player can walk under the roof, turn around the counter and rejoin the street at the next bay. |
| A weighing yard | Turn the 4.60 m scale island across the court and move the 2.10 m plant radius behind it. | The A marker is visible from the approach. The bale stack conceals a crouched player at the plant center. |
| Gallery | Cut a 3.30 m opening into the landing wall. The sill is 1.23 m above the landing. | The standing eye clears the sill by 0.45 m. The crouched eye sits 0.15 m below it. The north return still masks the center of A from the photographed landing position. |
| Bathhouse | An opening 3.40 m wide leads from the fountain to a right turn and a 3.20 m side exit. | The return wall stops the view from spawn to spawn. The slit in the roof and the niche mark the bend. |
| B street entry | Shift the entrance east. A rinse vat sits at the end of the straight and the drying rack lies across the plant apron. | The street bookmark used to see the crouched B center. The front wall now interrupts that line. At the interior threshold the drying rack interrupts it. |
| B side entry | The 3.05 m service door frames the short end of a 1.22 m vat. | At the sampled side entrance a standing observer sees the crouched B center over the vat. Lowering the observer to crouch height blocks that same line. |
| Rear depot | Open a covered cross-street between a loading shutter and the two site approaches. | The pier and stacked goods mark the west exit. The solid rear of the bathhouse keeps the spawn separate from the interior passage. |

### Opening route lengths

These are eight-direction grid paths from the first spawn slot to the nearest in-range grid point. The spacing was 0.25 m with a 0.31 m player radius, a 0.24 m maximum step up and diagonals disallowed across obstructed corners. The rotation starts at the A center. All times divide distance by the controller’s full 7 m/s sprint speed.

| Route | Previous length | Revised length | Revised sprint estimate |
| --- | ---: | ---: | ---: |
| Attack to A | 33.49 m | 41.25 m | 5.9 s |
| Attack to B | 35.35 m | 39.85 m | 5.7 s |
| Defense to A | 21.37 m | 18.02 m | 2.6 s |
| Defense to B | 25.65 m | 20.81 m | 3.0 s |
| A center to B radius | 37.83 m | 37.26 m | 5.3 s |

Moving the sites behind their street entrances pulled both rings toward the rear. The two attacker paths now differ by 1.40 m. The estimated defensive head start is 3.3 seconds at A and 2.7 at B. These figures describe arrival at the plant radius. First contact, route popularity and round win rates need human rounds. A two-client server check exercised the covered gate, bathhouse turn, B side entry, plant and rear-door defuse.
