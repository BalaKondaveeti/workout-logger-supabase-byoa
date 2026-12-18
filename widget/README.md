# Gym widget (iPhone home screen)

A web app can't add a home screen widget on iOS, so the widget runs in **Scriptable**, a free
app that turns a small script into a widget. It reads the same Supabase account as the gym app.

## Set up (once)

1. Install **Scriptable** from the App Store.
2. On the iPhone, open
   https://raw.githubusercontent.com/BalaKondaveeti/workout-logger-supabase-byoa/main/widget/gym-widget.js
   in Safari, select all and copy.
3. In Scriptable, tap **+**, paste, and rename the script to `Gym` (tap the title).
4. Tap ▶︎ to run it. Sign in with the gym app's email and password. They are kept in the iOS
   Keychain on this phone and only sent to Supabase.
5. Run it again to preview the small, medium and large widgets.
6. Long-press the home screen > **+** > Scriptable > pick a size > Add Widget. Long-press the new
   widget > **Edit Widget** > Script: `Gym`.

## What each size shows

| Size | Shows |
| --- | --- |
| Small | Days since your last workout (a tick if you went today), visits in 7 and 30 days |
| Medium | That, plus your splits with days since each (red after 4 days) |
| Large | Status strip, splits and the activity calendar |
| Lock screen | Days since the gym (circular, rectangular or inline) |

To choose a view yourself, set **Parameter** in Edit Widget to `status`, `splits` or `calendar`
(for example a medium widget with `calendar` shows the status and the calendar).

iOS refreshes widgets on its own schedule, usually every 15–60 minutes. Tapping the widget opens
the gym app's website. If the phone is offline the widget shows the last data it loaded.

To sign out, run the script in Scriptable and choose **Sign out**.
