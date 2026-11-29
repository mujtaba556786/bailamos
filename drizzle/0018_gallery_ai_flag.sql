-- Gallery images get an optional "isAiGenerated" flag (stored inside marketing_content.content_json).
-- Only the three existing AI visualisations are marked; real photos keep the flag absent (= false).
-- Matching is by the German title, so run it once against the live database after the deploy.
UPDATE marketing_content
SET content_json = json_set(
      content_json,
      '$.demoMedia.gallery',
      (
        SELECT json_group_array(
          json(
            CASE
              WHEN json_extract(item.value, '$.label.de') IN (
                'So wird unsere Bar aussehen (Visualisierung)',
                'Farbenfrohe Lampe mit mexikanischen Motiven',
                'Unser Außenbereich unter den Bäumen'
              )
              THEN json_set(item.value, '$.isAiGenerated', json('true'))
              ELSE item.value
            END
          )
        )
        FROM (
          SELECT value, key
          FROM json_each(json_extract(marketing_content.content_json, '$.demoMedia.gallery'))
          ORDER BY key
        ) AS item
      )
    ),
    version = version + 1
WHERE id = 'primary'
  AND json_type(content_json, '$.demoMedia.gallery') = 'array';
