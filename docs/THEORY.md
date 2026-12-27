# Frame2D — Theory & Notation

Short reference for the linear-elastic 2D frame solver and the indicative checks.
**Educational only — not a Eurocode design check.** For the user-facing feature list see [`FEATURES.md`](./FEATURES.md); for setup and architecture see the [README](../README.md) and [AGENTS.md](../AGENTS.md).

## Conventions and units

* Global axes: $X$ right, $Y$ up (metres). Angles are degrees counter-clockwise from $+X$: 0° = right, 90° = up, 180° = left, 270° = down.
* Local member axes: $x$ from node I to node J, $y$ 90° CCW from $x$; direction cosines $c=\cos\alpha$, $s=\sin\alpha$.
* Local DOFs: $[u_i,\ v_i,\ \theta_i,\ u_j,\ v_j,\ \theta_j]$.
* Model and solver values are strict SI (`m`, `N`, `N·m`, `Pa`, `m²`, `m⁴`, `kg/m³`, `m/s²`); display units are converted only in the UI.

## Structural model

### Euler–Bernoulli frame element

Axial + bending only (no shear deformation), linear elastic, small displacements.

$$
k_{local} = \begin{bmatrix}
\dfrac{EA}{L} & 0 & 0 & -\dfrac{EA}{L} & 0 & 0 \\
0 & \dfrac{12EI_z}{L^3} & \dfrac{6EI_z}{L^2} & 0 & -\dfrac{12EI_z}{L^3} & \dfrac{6EI_z}{L^2} \\
0 & \dfrac{6EI_z}{L^2} & \dfrac{4EI_z}{L} & 0 & -\dfrac{6EI_z}{L^2} & \dfrac{2EI_z}{L} \\
-\dfrac{EA}{L} & 0 & 0 & \dfrac{EA}{L} & 0 & 0 \\
0 & -\dfrac{12EI_z}{L^3} & -\dfrac{6EI_z}{L^2} & 0 & \dfrac{12EI_z}{L^3} & -\dfrac{6EI_z}{L^2} \\
0 & \dfrac{6EI_z}{L^2} & \dfrac{2EI_z}{L} & 0 & -\dfrac{6EI_z}{L^2} & \dfrac{4EI_z}{L}
\end{bmatrix}
$$

### Transformation, assembly and supports

$$
R = \begin{bmatrix} c & s & 0 \\ -s & c & 0 \\ 0 & 0 & 1 \end{bmatrix}, \quad
T = \begin{bmatrix} R & 0 \\ 0 & R \end{bmatrix}, \quad
u_{local} = T\,u_{global}, \quad
K_{global} = T^{\mathsf T}\,k_{local}\,T
$$

$$
K = \sum K_{global}, \qquad K_{ff}\,u_f = F_f, \qquad R_c = (K u - F)_c
$$

A singular $K_{ff}$ is reported as a mechanism. Supports constrain nodal translations and, for fixed supports, every rotational DOF at the node.

**Rigid connection groups:** each node has two translational DOFs (shared by all incident members). Rotations are assigned per group of incident member ends: ends in the same group share one rotational DOF (rigid); separate groups rotate independently (hinge). Without explicit groups, all ends at a node share one rotational DOF.

### Loads and self-weight

Distributed-load shape factor $f(t)$ with $t=s/L$: uniform $1$, triangular-start $1-t$, triangular-end $t$, triangular-symmetric $1-|2t-1|$.

Local components of a global distributed load $(q_X, q_Y)$: $q_x = q_X c + q_Y s$, $q_y = -q_X s + q_Y c$.

Consistent nodal loads for a uniform load (DOF order above):

$$
f_{eq} = \begin{bmatrix} q_x L/2 & q_y L/2 & q_y L^2/12 & q_x L/2 & q_y L/2 & -q_y L^2/12 \end{bmatrix}^{\mathsf T}
$$

Non-uniform loads are integrated with Simpson's rule using the Euler–Bernoulli shape functions
$N_1=1-t$, $N_2=1-3t^2+2t^3$, $N_3=L(t-2t^2+t^3)$, $N_4=t$, $N_5=3t^2-2t^3$, $N_6=L(-t^2+t^3)$.
Self-weight: $q_Y = -\rho A g$ (downward).

## Post-processing

Member end forces (local):

$$
p = k_{local}\,u_{local} - f_{eq,local}
$$

Internal force diagrams along the member:

$$
N(s) = -p_0 - \int_0^s q_x(\xi)\,d\xi, \quad
V(s) = p_1 + \int_0^s q_y(\xi)\,d\xi, \quad
M(s) = -p_2 + p_1 s + \int_0^s (s-\xi)\,q_y(\xi)\,d\xi
$$

Diagrams are sampled at 21 points; `maxAbs*` values feed the indicative checks.

**Presentation orientation:** solver results are stored in each member's local frame (node I → node J), so local signs flip when a member is drawn in the opposite direction. For display (canvas and Properties panel), diagrams are normalized to a canonical axis — left → right (increasing $X$), or bottom → top (increasing $Y$) for vertical members — with $s$ remapped and the bending moment sign flipped for reversed members. Axial force (tension positive) and shear are therefore invariant, and sagging moment stays positive regardless of the drawn direction.

Elastic curve (exact interior integration):

$$
u(s) = u_i + \frac{1}{EA}\int_0^s N(\xi)\,d\xi, \quad
\theta(s) = \theta_i + \frac{1}{EI_z}\int_0^s M(\xi)\,d\xi, \quad
v(s) = v_i + \theta_i s + \frac{1}{EI_z}\int_0^s (s-\xi)\,M(\xi)\,d\xi
$$

A small homogeneous cubic correction matches $u_j$, $v_j$, $\theta_j$ exactly at node J. Local to global:
$u_X = c\,u - s\,v$, $u_Y = s\,u + c\,v$.

## Indicative checks (educational, not a design check)

### Elastic stress

$$
\sigma_N = \frac{|N|_{max}}{A}, \qquad
\sigma_M = \frac{|M|_{max}}{W_z}, \qquad
\eta_\sigma = \frac{\sigma_N + \sigma_M}{f}
$$

$f = f_y$ for steel/timber/aluminium and $f = f_{ck}$ for concrete; no material partial factors.

### Compression buckling (simplified EC3 §6.3.1)

Applied only when a member has compression ($N_c = \max(0, -N_{min})$) and a defined $f_y$.
In-plane only (about $z$), effective length $L_{cr} = L$:

$$
i = \sqrt{\frac{I_z}{A}}, \qquad
N_{cr} = \frac{\pi^2 E I_z}{L_{cr}^2}, \qquad
\bar\lambda = \sqrt{\frac{A f_y}{N_{cr}}} = \frac{L_{cr}/i}{\pi\sqrt{E/f_y}}
$$

$$
\Phi = \frac{1}{2}\left[1 + \alpha_{imp}(\bar\lambda - 0.2) + \bar\lambda^2\right], \qquad
\chi = \min\left(1,\ \frac{1}{\Phi + \sqrt{\Phi^2 - \bar\lambda^2}}\right), \qquad
\eta_b = \frac{N_c}{\chi\,A\,f_y}
$$

$\alpha_{imp}$ by section shape: $0.21$ (curve a) for `I`, $0.49$ (curve c) for `RHS`/`RECT`.

### Governing utilization and deflection

$$
\eta = \max(\eta_\sigma,\ \eta_b), \qquad \text{pass if } \eta \le 1
$$

$$
\delta_{max} = \max_s \sqrt{u_X(s)^2 + u_Y(s)^2} \le \frac{L}{250}
$$

### Simplifications and out of scope

Single load case with characteristic loads; no partial factors or load combinations; no section
classification; no shear check; no lateral-torsional buckling or out-of-plane effects; no
second-order ($P$-$\Delta$) effects; no concrete (EC2) reinforcement, cracking or creep design;
buckling uses $L_{cr}=L$, one imperfection factor per shape and the steel formula for all $f_y$
materials; supports are nodal only.

## Symbols

| Symbol | Meaning | Unit |
|---|---|---|
| $E$ | Young's modulus | Pa |
| $f_y$ / $f_{ck}$ | yield strength / characteristic compressive strength | Pa |
| $\rho$ | density | kg/m³ |
| $g$ | gravity | m/s² |
| $A$ | cross-sectional area | m² |
| $I_z$ | second moment of area about local z | m⁴ |
| $W_z$ | elastic section modulus ($W_z = I_z/(h/2)$) | m³ |
| $L$ | member length | m |
| $L_{cr}$ | effective buckling length ($=L$) | m |
| $i$ | radius of gyration, $\sqrt{I_z/A}$ | m |
| $\alpha$ | member angle, CCW from $+X$ | deg / rad |
| $c, s$ | $\cos\alpha$, $\sin\alpha$ | – |
| $s$ | coordinate along member from node I | m |
| $t$ | normalized coordinate $s/L \in [0,1]$ | – |
| $N$ | axial force (tension positive) | N |
| $V$ (UI: $T$) | shear force | N |
| $M$ | bending moment | N·m |
| $q$ | distributed load | N/m |
| $u, v$ | local translations | m |
| $u_X, u_Y$ | global translations | m |
| $\theta$ | rotation | rad |
| $\delta$ | displacement magnitude | m |
| $K, k_{local}$ | assembled / element stiffness matrix | N/m … |
| $F$ | load vector | N, N·m |
| $T$ | transformation matrix | – |
| $\sigma_N, \sigma_M$ | axial / bending stress | Pa |
| $\eta_\sigma, \eta_b, \eta$ | stress, buckling and governing utilization | – |
| $\bar\lambda, \Phi, \chi$ | slenderness, buckling intermediate, reduction factor | – |
| $\alpha_{imp}$ | imperfection factor (buckling curve) | – |

## Validation and solver errors

* **Live validator:** duplicate ids, missing node/material/section references, zero-length members, rigid-group membership, dangling ends, no supports, unsupported islands.
* **Solver errors:** `INVALID_MODEL` (missing references, empty model), `MECHANISM` (singular stiffness matrix), `NUMERICAL` (non-finite solution).

## References

* EN 1993-1-1 (Eurocode 3) — §6.3.1 flexural buckling.
* EN 1992-1-1 (Eurocode 2) — material strengths only (used indicatively).
* Euler–Bernoulli beam theory; Direct Stiffness Method (matrix structural analysis).
