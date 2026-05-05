# FLEETCOM | Joint Integrated Air & Missile Defense (JIAMD) Simulator

<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

FLEETCOM is a high-fidelity, browser-based tactical simulation of a Joint Integrated Air and Missile Defense (JIAMD) system. Players take command of a defense node in a high-stakes scenario, managing multi-layered interceptor systems and airborne fighter assets to protect critical infrastructure from complex, coordinated saturation strikes.

## 🚀 Key Features

*   **Tactical Map Interface**: A real-time, interactive radar display with NTDS-style symbology, range rings, and topographic references.
*   **Multi-Layered Defense**: Manage a sophisticated battery of interceptors:
    *   **THAAD**: Long-range anti-ballistic missile system.
    *   **PAC-3 MSE**: Medium-range hit-to-kill interceptor for TBMs and cruise missiles.
    *   **Tamir (Iron Dome)**: Counter-rocket, artillery, and mortar (C-RAM) and UAS defense.
    *   **C-RAM / Laser CIWS**: Terminal point defense for leakers.
*   **Advanced Fighter AI**: Direct F-16E "Falcon" squadrons. Features include lead-pursuit intercepts, Visual Identification (VID) passes, and autonomous Fox-3 (AMRAAM) engagements.
*   **Realistic Kinematics**: Tracks follow ballistic arcs, sea-skimming profiles, and dynamic maneuvering. Interceptors feature fly-out durations and probability of kill (Pk) calculations.
*   **System C2**: Command and control through a tactical "Tote," system event logs, and secure network transmissions (HUNTRESS).
*   **Mobile Optimized**: Designed for precision on desktop and responsiveness on mobile, featuring touch gestures (pinch-to-zoom), contextual bottom sheets, and ergonomic "soft key" controls.

## 🛠 Tech Stack

*   **Framework**: [React 19](https://react.dev/)
*   **Build Tool**: [Vite 6](https://vitejs.dev/)
*   **Styling**: [Tailwind CSS 4](https://tailwindcss.com/)
*   **State Management**: [Zustand](https://github.com/pmndrs/zustand)
*   **Animations**: [Framer Motion](https://www.framer.com/motion/)
*   **Language**: TypeScript

## 🕹 Controls

### Keyboard Shortcuts
*   **[Space]**: Toggle Tactical Pause
*   **[1]**: Drop Track (Clear selection)
*   **[2]**: IFF Interrogate (Identify Friend or Foe)
*   **[3]**: Declare Hostile / Suspect
*   **[4]**: Engage THAAD
*   **[5]**: Engage PAC-3
*   **[6]**: Engage TAMIR
*   **[7]**: Acknowledge Alerts
*   **[8]**: Toggle Auto-Doctrine

### Mouse / Touch
*   **Drag**: Pan Map
*   **Scroll / Pinch**: Zoom In/Out
*   **Shift + Drag / Long Press**: Lasso Selection
*   **Tap Track**: Select / Hook Track
*   **Vector Button + Map Tap**: Issue intercept vector to Fighters

## 🏁 Getting Started

### Prerequisites
*   [Node.js](https://nodejs.org/) (Latest LTS recommended)

### Installation
1.  **Clone the repository**
2.  **Install dependencies**:
    ```bash
    npm install
    ```
3.  **Run the development server**:
    ```bash
    npm run dev
    ```
4.  **Open the app**: Navigate to `http://localhost:3000`

## 📡 Scenario: Operation Desert Shield
Command the Northern Emirates Sector during a massive coordinated strike. Intelligence indicates a saturation attack targeting Dubai's critical infrastructure (Port Rashid, DXB, Burj Khalifa). Monitor for "Warning Red" signatures, manage civilian traffic diversions, and coordinate the layered defense to ensure a 0% leaker rate.

---
*Built with precision for tactical simulation enthusiasts.*
