# CareerMentor — Scalability Architecture

## 1. Architecture Overview
CareerMentor runs as a unified full-stack Node.js + Vite React application on port `3000`. 
- **Stateless Application Tier**: Express REST API and WebSocket gateway can be scaled horizontally behind a load balancer with sticky sessions or distributed Redis state.
- **Database Tier**: Embedded SQLite can scale to single-node limits or migrate to managed PostgreSQL for multi-container high availability deployments.
