# Sicily House: website + admin panel (student demo)

Needs only Python 3.8 or newer. Nothing to install.

## Run
    cd sicily-hotel
    python3 server.py          (Windows: py server.py)

Website: http://localhost:8000
Admin:   http://localhost:8000/admin  (create your password on first visit)
Stop with Ctrl + C. If the port is busy: PORT=8001 python3 server.py

## Admin panel
- Rooms & photos: add, edit, hide, reorder, delete; upload, caption and reorder photos
- Offers: add, edit, hide, delete
- Website content: headline, text, section photos, contact details
- Bookings and guest requests: search, change status, delete

## Your data
Everything is saved in the data/ folder. Copy it to back up.
Delete data/ to reset the site and the admin password.

## Deploy to Vercel (student, non-commercial)
1. In this folder: `npx vercel` (sign in, accept the defaults).
2. vercel.com > your project > Storage: add Upstash Redis (free plan) and connect it.
3. Project > Settings > Environment Variables: add ADMIN_PASSWORD (long and unique).
4. In this folder: `npx vercel --prod`

The online site starts from seed.json. Photos and edits made on localhost are not copied.

## Limits
Demo only. No payments, email or real hotel system.
The assistant follows a script; it is not a real AI model.
Do not collect real guest data: there is no reviewed privacy policy.
