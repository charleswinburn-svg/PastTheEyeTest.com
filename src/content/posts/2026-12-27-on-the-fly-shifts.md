---
title: Assuming Puck Location For On-The-Fly Shifts
date: 2026-12-27
type: article
tags: [nhl]
cover: /posts/on-the-fly-shifts/fig1-pipeline.png
preview: /posts/on-the-fly-shifts/share.jpg
share: /posts/on-the-fly-shifts/share.jpg
pinned: true
---

Without public puck tracking, one question I have always had is how to treat on-the-fly shifts. The main public number that we have available is just “% of On-the-fly shifts”, but nothing more. In this article, I will recap what I found about on-the-fly changes and how we can classify them with the public data we have, and how much classifying them matters.

<figure>
  <img src="/posts/on-the-fly-shifts/caufield-veleno-change.gif" alt="Cole Caufield coming on for Joe Veleno on the fly, Canadiens at Rangers" loading="lazy" />
  <figcaption>Example of an on-the-fly shift: Cole Caufield comes on for Joe Veleno</figcaption>
</figure>

## Model Pipeline + Training

The NHL allows play-by-play and shift charts to be published publicly after every game, and shift charts track when each player’s shift starts and ends, with occasional 1-5 second clock errors. From this, we can build a decent pipeline to model where the puck is during these on-the-fly shifts. To classify where the puck is, I built 2 LightGBM classifiers to tell which half the puck was in, and 2 neural networks to try to decide exactly where the puck was within the half. Here is the full pipeline and a look at how the model was built:

<figure>
  <img src="/posts/on-the-fly-shifts/fig1-pipeline.png" alt="Flowchart of the model: play-by-play and shift charts are cleaned and masked, features feed two halves classifiers and the rink-map networks, then a held-out test and predicted odds" loading="lazy" />
  <figcaption>Figure 1: How the model was built</figcaption>
</figure>

A simpler illustration of the above pipeline is this rink visual, which shows the actual model inputs. This is a real shift from Winnipeg vs. Vancouver, specifically at 10:31 in the 1st period.

<figure>
  <img src="/posts/on-the-fly-shifts/fig2-real-shift.jpg" alt="Rink diagram of one hidden event, the inputs used and their share of importance, and the model’s verdict: attacking half, 97%, correct" loading="lazy" />
  <figcaption>Figure 2: How the classifier worked on a real shift (specifically 3 Winnipeg forwards)</figcaption>
</figure>

There is only one single source of truth we can really have for knowing exactly where the puck is at a given time within testing, and it’s the limited puck tracking from the Big Data Cup, by Stathletes, between 3 games in 2024-25 and 10 games in 2025-26, and a nice ground estimate with the ≈254,000 NHL shifts in which an event happened within 1 second of the line change, which was the truth I used for NHL recorded events. Here is the final SHAP beeswarm (local explainability) of what drove the model within testing (14 most important features in the conjoined halves classifier):

<figure>
  <img src="/posts/on-the-fly-shifts/fig3-shap.png" alt="SHAP beeswarm of the 14 most important features, led by the up-ice point between events" loading="lazy" />
  <figcaption>Figure 3: Local Explainability (SHAP), 14 most important features</figcaption>
</figure>

## The Neutral Zone Conundrum

Before publishing, I made 9 versions of this, and I kept running into the same problem as I tried to classify offensive zone, neutral zone, and defensive zone starts. The model kept collapsing due to the neutral zone, for a number of reasons, especially against the puck tracking test.

The first reason is that when the model was not sure, it picked the neutral zone far too often, which led to the whole model collapsing, even if it was sure that it was in the neutral zone:

<figure>
  <img src="/posts/on-the-fly-shifts/fig4-three-zones.png" alt="Three-zone model against the tracked puck: how well it tells zones apart, its calls against the puck, and neutral zone odds" loading="lazy" />
  <figcaption>Figure 4: Model correctness using all 3 zones, and neutral zone reliability</figcaption>
</figure>

After searching for the culprit, the verdict was simpler than I originally thought. The puck simply does not spend much time in the neutral zone, and that showed up when testing against the puck tracking. When combined with possible clock error adjustments, it’s really impossible to decipher neutral zone shifts from pucks that are across the blue line. The puck spends ≈2-4 seconds on average in the neutral zone, on average, while it spans close to 10-15 seconds on average when across the blue line.

<figure>
  <img src="/posts/on-the-fly-shifts/fig5-time-in-zone.png" alt="How long the puck stays in each zone, and how often the zone is the same after a clock error of up to 3 seconds" loading="lazy" />
  <figcaption>Figure 5: How long the puck stayed in each zone when tracked</figcaption>
</figure>

To account for this, I just simplified the question to which side of the red line it was on and classified by half instead of by zone, as that was impossible, which improved the model drastically when trained against puck tracking.

## Validation + Results

For the final tests, I trained against the events in which we know where the puck is at the line change, as referenced earlier (254,000 NHL shifts in which an event happened within 1 second of the line change, with the event hidden), and then the tracked puck data as well. The model is well calibrated when it is sure, as calibration straightens out when the model is more confident, and it lies within the interval of the error bars that come with the possible clock error and untracked puck movement.

<figure>
  <img src="/posts/on-the-fly-shifts/fig6-results.png" alt="Model accuracy and reliability on NHL events and on tracked puck data, by who changed" loading="lazy" />
  <figcaption>Figure 6: Full model results on known shifts, split by NHL events + Big Data Cup puck tracking. Simple guess (gray) = always guessing attacking zone</figcaption>
</figure>

As displayed, the final model picked the right half of the ice 87% of the time, and beats just guessing the offensive zone when 1, 2, or 3+ players are changing at one time. The model is honest when displaying the odds as it gets more certain, though there is some gray area when it is too close to call (usually within 10 feet of the red line). The real gain is with forwards, as the model gets them right closer to 68% of the time, which shows a 23.64% relative gain in puck tracking testing. A big reason as to why forwards get a big gain is because they get off the ice a lot more when the puck is in transition (or moving up the ice), leading to there being a 12% share being within 50%-60% model certainty, but when it is certain for transition events, the puck usually starts in the forward’s own zone.

<figure>
  <img src="/posts/on-the-fly-shifts/fig7-puck-location.png" alt="Puck location at on-the-fly changes in 2025-26, all skaters, forwards and defensemen" loading="lazy" />
  <figcaption>Figure 7: Average distribution of where on-the-fly changes occur by position</figcaption>
</figure>

The neural networks to assume exact puck location have an 11% error against the exact puck, as the puck was around the 680 grids a lot more often than not. It was the most reliable model within testing, and it matched the calibration slope within the 10-foot radius of the actual puck itself. A key thing to note about the neural networks and the classifiers is that they are not meant to be used on a single-shift or game-level basis, as around one in every 8-9 shifts is misclassified, but over the span of a season, they will give you a pretty good idea of a player’s shifts.

<figure>
  <img src="/posts/on-the-fly-shifts/fig8-neural-networks.png" alt="Neural network puck maps against the tracked puck, with reliability and scores" loading="lazy" />
  <figcaption>Figure 8: Full Neural Network puck map testing</figcaption>
</figure>

## Data Application

My main findings focus on forwards, as defensemen usually make safe changes that don't affect play much. However, there is a noticeable effect for forwards based on where they change and what ensues, though most of these things are just common sense. For example, there is a noticeable positive correlation between xGF% and on-the-fly puck position at the time of the change, especially as the puck gets deeper into the zone.

<figure>
  <img src="/posts/on-the-fly-shifts/fig9-forward-xgf.png" alt="Forward xGF% over the next 30 seconds by where the puck was at the change, against faceoffs" loading="lazy" />
  <figcaption>Figure 9: Forward expected goals share within the first 30 seconds of their shift based on where the puck started</figcaption>
</figure>

The flattening out for own-end changes is because most of those changes come when the defenseman has the puck behind the net, and both teams are changing. Getting the puck in deep and changing is almost as good as having an offensive zone faceoff at 5v5, which was a bit surprising to me.

The fatigue effect itself is also noticeable, no matter where the puck is on the ice, which, again, is self-explanatory; however, the effect is very large and exploitable:

<figure>
  <img src="/posts/on-the-fly-shifts/fig10-ice-time-grid.png" alt="Heat grid of Team 1 xGF% by both teams’ average seconds on ice" loading="lazy" />
  <figcaption>Figure 10: Heat grid for team 1 (y-axis) xGF% based on their ice time and Team 2 ice time</figcaption>
</figure>

## Limits

The biggest limit is that there is no exact puck tracking, so we can’t really say for certain what occurs on the majority of shifts, so model error could fluctuate. 87% is the result that I got on a relatively small portion of shifts scattered, but it could be bigger for shifts with less certainty (i.e., set play by a defenseman behind the net with events that are 20 seconds apart).

The shift clock error (as mentioned in Figure 5) is corrected for within the model, but again, we have to make assumptions because these Big Data Cup games do not match directly to NHL games. The clock error within NHL games is more precise, but there’s really no way of knowing within the Big Data Cup data how true it is. Because of the aforementioned neutral zone uncertainty, this could be a potential issue that arises with the shifts in the 60-70% certainty range.

---

Thank you for reading! I am still working on ways to visualize this data for this site, so stay tuned. As mentioned before, all puck tracking comes from Stathletes (@HockeyAnalytics on X), and it was very fun working with it. I will be posting long form articles like this more, but I also will be posting shorter ones as well, for hockey and baseball. As always, if you have any questions, you can always DM me on X (@PastTheEyeTest).
