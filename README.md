# Kaya Mundi

A modern travel platform developed for **Kaya Mundi**, designed to provide a personalized digital travel experience.

<p align="center">
  <a href="https://kayamundi.vercel.app/">Live Website</a>
  ·
  <a href="https://github.com/EventHorizon-ia/EventHorizon-Web">EventHorizon-Web</a>
</p>

## About

Kaya Mundi is a mobile-first travel application created to connect travelers with curated destinations, travel experiences, and personalized trip planning.

The platform combines an elegant interface with customer authentication, profile management, destination discovery, and a personalized travel experience.

## Features

### Travel Experience
- Destination discovery and exploration
- Detailed destination information
- Curated travel experiences
- Travel regions and styles
- Personalized travel information
- Mobile-first responsive interface

### Customer Accounts
- Account registration and login
- Email and password authentication
- Password recovery
- Persistent authentication sessions
- Customer profile management
- Favorite destinations
- Travel request workflow

### Database & Security
- Supabase integration
- PostgreSQL database
- Customer profile storage
- Favorite destinations storage
- Row Level Security (RLS)
- User-specific data access policies

## Technologies

| Technology | Purpose |
|---|---|
| HTML5 | Application structure |
| CSS3 | Styling and responsive design |
| JavaScript (ES6+) | Application logic and interactions |
| Supabase | Backend services and authentication |
| PostgreSQL | Database |
| Git & GitHub | Version control |
| Vercel | Deployment |

## Project Structure

```text
kaya-mundi/
│
├── index.html
├── styles.css
├── app.js
├── data.js
│
├── supabase-config.js
├── supabase-client.js
├── supabase-schema.sql
│
└── README.md
```

## Supabase Configuration

The application uses Supabase for authentication and database services.

Configure the project credentials in `supabase-config.js`:

```js
window.KAYA_SUPABASE_CONFIG = {
  url: 'https://your-project.supabase.co',
  anonKey: 'your-public-key'
};
```

Only the public Publishable/Anon key should be used in frontend code. Never expose the Supabase `service_role` or secret key.

## Database Security

Customer-specific information is protected through Supabase Row Level Security (RLS).

Database policies ensure that authenticated users can only access their own private records.

## Deployment

The application is deployed through Vercel.

**Production URL:** https://kayamundi.vercel.app/

## Development Team

Developed collaboratively by **EventHorizon AI**.

## Related Projects

Explore more projects developed by EventHorizon AI:

**[EventHorizon-Web — Main Projects Repository](https://github.com/EventHorizon-ia/EventHorizon-Web)**

## License

This project is proprietary and developed for Kaya Mundi.

All rights reserved.
