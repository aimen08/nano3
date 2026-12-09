// A hand-made layered SVG in the same shape Nano Banana 3's svg_layering output is asked for:
// top-level <g id="layer-..."> groups, back-to-front, with live <text>. Used to try the editor offline.

export const DEMO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080">
  <defs>
    <radialGradient id="bgGlow" cx="50%" cy="38%" r="75%">
      <stop offset="0" stop-color="#3a3f47"/>
      <stop offset="0.55" stop-color="#1d2026"/>
      <stop offset="1" stop-color="#0d0f12"/>
    </radialGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a2d33"/>
      <stop offset="1" stop-color="#121418"/>
    </linearGradient>
    <linearGradient id="bottleBody" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#b8361a"/>
      <stop offset="0.28" stop-color="#ff6a3d"/>
      <stop offset="0.5" stop-color="#f2582c"/>
      <stop offset="1" stop-color="#9c2c14"/>
    </linearGradient>
    <linearGradient id="cap" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#1b1d21"/>
      <stop offset="0.35" stop-color="#4a4e56"/>
      <stop offset="1" stop-color="#121316"/>
    </linearGradient>
    <radialGradient id="shadow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#000" stop-opacity="0.65"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <g id="layer-background">
    <rect width="1080" height="1080" fill="url(#bgGlow)"/>
    <rect y="760" width="1080" height="320" fill="url(#floor)"/>
    <g fill="#ffcf8a" opacity="0.55">
      <circle cx="120" cy="140" r="3"/><circle cx="210" cy="320" r="2"/><circle cx="930" cy="110" r="3"/>
      <circle cx="980" cy="380" r="2"/><circle cx="80" cy="520" r="2.5"/><circle cx="860" cy="560" r="2"/>
      <circle cx="320" cy="90" r="2"/><circle cx="760" cy="270" r="2.5"/><circle cx="1010" cy="660" r="2"/>
    </g>
    <g stroke-linecap="round" fill="none">
      <path d="M-10 830 L250 690" stroke="#3b2a1c" stroke-width="5"/>
      <path d="M12 818 L56 830 M12 818 L26 775 M33 807 L76 818 M33 807 L47 765 M55 795 L95 805 M55 795 L68 756 M77 783 L115 793 M77 783 L89 746 M98 772 L134 781 M98 772 L110 737 M120 760 L154 769 M120 760 L131 727 M142 748 L173 757 M142 748 L152 717 M163 737 L193 744 M163 737 L173 708 M185 725 L212 732 M185 725 L194 698 M207 713 L232 720 M207 713 L215 689 M228 702 L251 708 M228 702 L236 679" stroke="#1e5a36" stroke-width="7"/>
      <path d="M1090 840 L830 700" stroke="#3b2a1c" stroke-width="5"/>
      <path d="M1068 828 L1054 785 M1068 828 L1024 840 M1047 817 L1033 775 M1047 817 L1004 828 M1025 805 L1012 766 M1025 805 L985 815 M1003 793 L991 756 M1003 793 L965 803 M982 782 L970 747 M982 782 L946 791 M960 770 L949 737 M960 770 L926 779 M938 758 L928 727 M938 758 L907 767 M917 747 L907 718 M917 747 L887 754 M895 735 L886 708 M895 735 L868 742 M873 723 L865 699 M873 723 L848 730 M852 712 L844 689 M852 712 L829 718" stroke="#1e5a36" stroke-width="7"/>
    </g>
    <circle cx="205" cy="745" r="20" fill="#c8312a"/><circle cx="199" cy="739" r="6" fill="#fff" opacity="0.35"/>
    <circle cx="880" cy="752" r="18" fill="#d9a441"/><circle cx="875" cy="746" r="5" fill="#fff" opacity="0.4"/>
  </g>

  <g id="layer-hero-bottle">
    <ellipse cx="540" cy="812" rx="190" ry="26" fill="url(#shadow)"/>
    <rect x="452" y="300" width="176" height="62" rx="14" fill="url(#cap)"/>
    <rect x="470" y="352" width="140" height="22" rx="4" fill="#2b2e34"/>
    <path d="M430 400 Q430 372 470 372 L610 372 Q650 372 650 400 L650 770 Q650 806 612 806 L468 806 Q430 806 430 770 Z" fill="url(#bottleBody)"/>
    <rect x="452" y="400" width="18" height="380" rx="9" fill="#ffffff" opacity="0.18"/>
    <text x="540" y="600" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-weight="800" font-size="34" letter-spacing="6" fill="#2a120a" opacity="0.75">KOVA</text>
  </g>

  <g id="layer-headline">
    <text x="540" y="122" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-weight="600" font-size="46" letter-spacing="3" fill="#FFFFFF">THE GIFT THAT</text>
    <rect x="250" y="150" width="580" height="70" fill="#E8492F"/>
    <text x="540" y="202" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-weight="800" font-size="50" letter-spacing="2" fill="#FFFFFF">KEEPS IT HOT</text>
    <rect x="290" y="230" width="500" height="64" fill="#E8492F"/>
    <text x="540" y="278" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-weight="800" font-size="44" letter-spacing="2" fill="#FFFFFF">ALL DAY LONG</text>
  </g>

  <g id="layer-benefits" font-family="Montserrat, Arial, sans-serif" font-weight="600" font-size="28" fill="#FFFFFF" text-anchor="middle">
    <text x="210" y="915"><tspan x="210">24h Hot</tspan><tspan x="210" dy="1.25em">48h Cold</tspan></text>
    <line x1="375" y1="885" x2="375" y2="975" stroke="#E8492F" stroke-width="3"/>
    <text x="540" y="915"><tspan x="540">Leak-Proof</tspan><tspan x="540" dy="1.25em">One-Hand Lid</tspan></text>
    <line x1="705" y1="885" x2="705" y2="975" stroke="#E8492F" stroke-width="3"/>
    <text x="870" y="915"><tspan x="870">Free Holiday</tspan><tspan x="870" dy="1.25em">Shipping</tspan></text>
  </g>
</svg>`;
