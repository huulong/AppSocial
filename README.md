# SocialApp — Báo cáo phân tích dự án

[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-deployed-success)](https://app-social-theta.vercel.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-99.4%25-3178c6)](https://github.com/huulong/AppSocial)
[![Firebase](https://img.shields.io/badge/Firebase-Firestore%20%7C%20Auth-orange)](https://firebase.google.com/)

> **Repository:** [huulong/AppSocial](https://github.com/huulong/AppSocial)  
> **Phiên bản phân tích:** 8 tháng 12 năm 2026  
> **Mô tả hiện tại:** Demo  
> **Trạng thái:** Public, chưa có giấy phép, chưa phát hành

## 1. Giới thiệu

**SocialApp** là một ứng dụng mạng xã hội dành cho môi trường web và thiết bị di động. Dự án cung cấp các chức năng cốt lõi như đăng nhập bằng Google, bảng tin, bài viết nhiều chủ đề, story, theo dõi người dùng, lời mời kết bạn, bookmark, thông báo, tin nhắn trực tiếp, chat nhóm, trạng thái trực tuyến, gọi thoại/gọi video và trung tâm điều hành.

Ứng dụng được xây dựng bằng **React 19 + TypeScript + Vite**, sử dụng **Firebase Authentication** và **Cloud Firestore** làm backend, đồng thời được cấu hình dưới dạng PWA để có thể cài đặt trên thiết bị.

## 2. Mục tiêu và phạm vi

- Xây dựng một sản phẩm mạng xã hội demo có thể trải nghiệm trực tiếp.
- Hỗ trợ tương tác xã hội theo thời gian thực.
- Tách biệt dữ liệu cá nhân và dữ liệu công khai bằng Firestore Security Rules.
- Cung cấp giao diện responsive cho desktop và mobile.
- Hỗ trợ kiểm duyệt, báo cáo nội dung và phân quyền điều hành.
- Hỗ trợ tự động build và triển khai bằng GitHub Actions.

## 3. Công nghệ sử dụng

| Thành phần | Công nghệ | Vai trò |
|---|---|---|
| UI framework | React 19 | Xây dựng giao diện theo component |
| Ngôn ngữ | TypeScript | Lập trình kiểu dữ liệu mạnh |
| Build tool | Vite 8 | Development server và production build |
| Styling | Tailwind CSS 4 | Giao diện responsive và theme sáng/tối |
| Backend | Firebase Authentication | Xác thực người dùng bằng Google |
| Cơ sở dữ liệu | Cloud Firestore | Lưu trữ dữ liệu và realtime subscription |
| Icons | Lucide React | Bộ biểu tượng giao diện |
| Animation | Motion | Hiệu ứng chuyển động |
| PWA | vite-plugin-pwa + Workbox | Cài đặt và cache tài nguyên |
| AI SDK | @google/genai | Tích hợp khả năng Gemini |
| CI/CD | GitHub Actions | Build và deploy GitHub Pages |

Theo thống kê ngôn ngữ của GitHub, dự án gồm **99.4% TypeScript** và **0.6% thành phần khác**.

## 4. Kiến trúc hệ thống

```text
Người dùng
   │
   ▼
React PWA (Vite)
   │
   ├── Firebase Authentication (Google)
   ├── Cloud Firestore (Realtime subscriptions)
   ├── WebRTC / Call state trong Firestore
   └── @google/genai (khả năng tích hợp)
   │
   ▼
GitHub Pages / nền tảng hosting tĩnh
```

Dữ liệu giao tiếp trực tiếp với Firestore. `src/App.tsx` giữ trạng thái điều hướng và đăng ký realtime cho hồ sơ, bài viết, story, thông báo, chat, nhóm, friend requests và cuộc gọi.

## 5. Cấu trúc thư mục

```text
.
├── .github/workflows/deploy.yml  # CI/CD build và deploy GitHub Pages
├── public/                       # Icons, ảnh PWA và tài nguyên tĩnh
├── src/
│   ├── App.tsx                   # Shell ứng dụng và realtime subscriptions
│   ├── firebase.ts               # Khởi tạo Firebase và xử lý lỗi
│   ├── index.css                 # Style toàn cục
│   ├── main.tsx                  # Entry point
│   ├── components/               # Feed, chat, profile, call, operator...
│   ├── hooks/                    # Theme và PWA install hooks
│   ├── types/social.ts           # Model và hằng số miền ứng dụng
│   └── utils/                    # Media, âm thanh và quan hệ bạn bè
├── firestore.rules               # Chính sách bảo mật Firestore
├── firestore.rules.test.ts       # Đặc tả 12 kịch bản kiểm thử bảo mật
├── security_spec.md              # Bất biến bảo mật
├── firebase-applet-config.json   # Cấu hình Firebase phía client
├── vite.config.ts                # Vite, PWA và alias
└── package.json                  # Scripts và dependencies
```

## 6. Chức năng chính

### 6.1. Xác thực và hồ sơ

- Đăng nhập bằng Google.
- Tự động tạo private user record và public profile.
- Cập nhật tên hiển thị, handle, bio, địa điểm, công việc, avatar và ảnh bìa.
- Giao diện sáng/tối.
- Trạng thái đăng nhập và hồ sơ được bootstrap tự động.

### 6.2. Bảng tin và tương tác

- Đăng bài viết theo chủ đề.
- Tạo bài chứa văn bản, hình ảnh, video hoặc chia sẻ bài viết.
- Lọc theo chủ đề, từ khóa, chế độ tất cả/đang theo dõi/đã lưu.
- Like hoặc reaction nhiều loại.
- Bình luận và trả lời theo luồng.
- Hỗ trợ mention trong bình luận.
- Bookmark bài viết.
- Story công khai.

### 6.3. Bạn bè và mạng xã hội

- Khám phá thành viên.
- Theo dõi/bỏ theo dõi.
- Gửi, chấp nhận hoặc xóa lời mời kết bạn.
- Theo dõi trạng thái online và last-active.
- Hiển thị hồ sơ người dùng và các bài viết liên quan.

### 6.4. Tin nhắn và cuộc gọi

- Tin nhắn trực tiếp theo hội thoại hai người.
- Chat nhóm tối đa 30 thành viên theo giới hạn trong Security Rules.
- Trạng thái typing, delivered và seen.
- Thông báo tin nhắn mới bằng âm thanh và live toast.
- Gọi thoại/gọi video; trạng thái cuộc gọi gồm ringing, connected, ended và declined.
- Hỗ trợ signaling WebRTC qua dữ liệu Firestore.

### 6.5. Thông báo và kiểm duyệt

- Thông báo tương tác, mention, theo dõi, kết bạn và cuộc gọi nhỡ.
- Báo cáo bài viết vi phạm.
- Operator/moderator quản lý báo cáo, quản trị viên và nội dung.
- Gỡ bài hoặc story khi có quyền.

### 6.6. PWA

- Manifest tiếng Việt và biểu tượng nhiều kích thước.
- Chế độ standalone.
- Hỗ trợ auto-update.
- Workbox cache các tài nguyên JS, CSS, HTML, SVG, PNG và ICO.
- Nút cài đặt PWA trong giao diện.

## 7. Phân tích bảo mật

### 7.1. Điểm mạnh

- Áp dụng verified email cho các thao tác ghi nhạy cảm.
- Tách riêng PII trong `/users/{userId}`.
- Không cho phép list private user records.
- Ràng buộc mọi trường dữ liệu bằng `hasAll` và `hasOnly`.
- Giới hạn độ dài chuỗi, loại dữ liệu và danh sách cho nhiều collection.
- Liên kết `authorId`, `senderId`, `userId` hoặc `actorId` với `request.auth.uid`.
- Khóa conversation/group chat theo danh sách thành viên.
- Dùng `request.time` thay vì timestamp do client gửi lên.
- Kiểm soát thay đổi reaction, likesCount, commentsCount, followersCount bằng diff và tồn tại tài liệu liên quan.
- Tách quyền operator/moderator khỏi người dùng thường.
- Có tài liệu **Security Specification** và danh sách 12 “Dirty Dozen” payloads.

### 7.2. Rủi ro và điểm cần cải thiện

1. **Thử nghiệm bảo mật vẫn ở dạng đặc tả**  
   `firestore.rules.test.ts` mô tả các case nhưng chưa thấy framework chạy emulator hoặc assertion thực tế. Cần thêm Firebase Emulator và CI để có kết quả tự động.

2. **Thiếu luật cho collection gọi** trong phần rules được trích xuất không đầy đủ; cần rà soát riêng collection `calls` và ICE candidates khi triển khai.

3. **Chứa cấu hình Firebase phía client**  
   Đây là cấu hình công khai theo thiết kế của Firebase, nhưng nên kiểm tra Firebase App Check, domain/Origin restriction và billing quotas.

4. **Quản trị viên hard-code một email**  
   Rule ưu tiên email chính xác cho operator. Cách này tiện demo nhưng nên hoàn toàn chuyển sang custom claims hoặc collection admin được kiểm soát.

5. **Không có license**  
   Repository công khai nhưng không nêu điều khoản tái sử dụng. Nên thêm một license hợp lệ nếu dự án có mục đích mở.

6. **Thiếu test chức năng và test component**  
   Không thấy Vitest, React Testing Library hoặc test end-to-end. Phạm vi test chủ yếu tập trung vào security spec.

7. **Chưa có CI lint/test khi PR**  
   Workflow hiện tại chỉ build và deploy. Nên bổ trợ lint, type-check, unit test và security rules test cho pull request.

8. **Dữ liệu và counter có thể phát sinh race condition phía client**  
   Một số counter được cập nhật bằng increment/delta. Nên cân nhắc transaction hoặc Cloud Functions cho các nghiệp vụ quan trọng.

9. **Media lưu trong Firestore theo data URL**  
   Rule cho phép media asset tối đa khoảng 260 KB theo chuỗi base64. Mô hình này có thể tăng chi phí đọc và kích thước tài liệu; Firebase Storage hoặc CDN phù hợp hơn cho media quy mô.

10. **Thiếu tài liệu vận hành**  
    README ban đầu không tồn tại, đồng thời thiếu hướng dẫn cấu hình môi trường và quy trình test/deploy.

## 8. Đánh giá chất lượng mã nguồn

### Điểm mạnh

- Phân chia component rõ ràng theo từng miền chức năng.
- Có type model tập trung trong `src/types/social.ts`.
- Có ErrorBoundary và xử lý lỗi Firestore tập trung.
- Lưu ý cleanup subscription trong `useEffect`.
- Hỗ trợ offline indicator và presence heartbeat.
- Giao diện có trạng thái loading, empty state và điều hướng mobile/desktop.
- Hình ảnh và assets được đóng gói local thay vì phụ thuộc hoàn toàn vào URL bên ngoài.

### Điểm cần cải thiện

- `src/App.tsx` rất lớn, giữ quá nhiều state và subscription trong một component.
- Nhiều callback/nội dung ghi dữ liệu có thể được đưa thành custom hooks hoặc service modules.
- Chưa có separation rõ giữa UI, repository/data access và domain logic.
- Chưa có logging/telemetry tập trung cho production.
- Chưa có môi trường `.env` cho cấu hình runtime; cần tránh commit thông tin nhạy cảm trong tương lai.
- Package scripts thiếu `test` và CI lint đầy đủ.
- Tên package vẫn là `react-example`, chưa đổi thành tên thương hiệu của sản phẩm.

## 9. Quy trình phát triển và chạy dự án

### Yêu cầu

- Node.js 22 trở lên.
- npm hoặc Bun.
- Tài khoản Firebase và project tương ứng.
- Google Authentication đã được bật.
- Cloud Firestore đã được tạo.

### Cài đặt

```bash
npm install
```

### Chạy môi trường development

```bash
npm run dev
```

Ứng dụng mặc định chạy tại `http://localhost:3000`.

### Kiểm tra kiểu TypeScript

```bash
npm run lint
```

### Build production

```bash
npm run build
```

Kết quả build nằm trong thư mục `dist/`.

### Preview bản build

```bash
npm run preview
```

### Biến môi trường

Repository có `.env.example`, nhưng phần khởi tạo hiện tại chủ yếu lấy cấu hình Firebase từ `firebase-applet-config.json`. Khi triển khai thực tế, nên chuyển sang biến môi trường Vite (`VITE_*`) và không commit secret nhạy cảm.

## 10. Triển khai

Workflow `.github/workflows/deploy.yml` thực hiện:

1. Chạy khi push lên `main` hoặc `master`.
2. Cài Node.js 22.
3. Chạy `npm install`.
4. Chạy `npm run build`.
5. Upload thư mục `dist/`.
6. Deploy bằng `actions/deploy-pages@v4`.

Repository cũng có `homepage` trỏ đến bản Vercel: `https://app-social-theta.vercel.app`.

## 11. Báo cáo đánh giá tổng thể

### Đánh giá mức độ hoàn thiện

**SocialApp là một demo mạng xã hội khá toàn diện**, không chỉ là màn hình mockup. Dự án có xác thực, database realtime, phân quyền, chat, gọi, PWA, báo cáo nội dung và workflow deploy.

| Hạng mục | Đánh giá |
|---|---|
| Tính năng người dùng | Tốt |
| Giao diện responsive | Tốt |
| Kiến trúc frontend | Trung bình — cần tái cấu trúc App.tsx |
| Mô hình dữ liệu | Khá tốt |
| Bảo mật Firestore | Khá tốt — cần test emulator thực tế |
| Kiểm thử | Cần bổ sung mạnh |
| CI/CD | Cơ bản, cần test và lint |
| Tài liệu | Cần hoàn thiện |
| Tính sẵn sàng production | Chưa hoàn toàn |

### Khuyến nghị ưu tiên

1. Viết runnable test cho toàn bộ `firestore.rules` bằng Firebase Emulator.
2. Thêm App Check, rate limiting và giám sát backend.
3. Tách `App.tsx` thành hooks/services theo bài viết, chat, profile và moderation.
4. Thêm Vitest và React Testing Library cho component trọng yếu.
5. Mở rộng CI với lint, test và security rules test.
6. Chuyển media lớn sang Firebase Storage/CDN.
7. Thay hard-coded operator email bằng custom claims/admin model chuẩn hơn.
8. Thêm license, hướng dẫn cài đặt Firebase, tài khoản demo và quy trình đóng góp.
9. Bổ sung issue templates, changelog và release process.
10. Rà soát dependencies và cập nhật lockfile nếu triển khai dài hạn.

## 12. Kết luận

SocialApp là một demo đáng chú ý, thể hiện khá đầy đủ quy trình xây dựng một mạng xã hội hiện đại: UI React, xác thực Firebase, realtime database, PWA, chat, gọi và kiểm duyệt. Nền tảng mã nguồn có tiềm năng để phát triển thành MVP.

Tuy nhiên, để chuyển từ bản demo sang production, dự án cần bổ sung kiểm thử tự động, kiểm chứng bảo mật bằng Firebase Emulator, quản lý secret/configuration chuẩn, test E2E, CI đầy đủ, tối ưu architecture và media storage.

## Thông tin repository

- **Tên:** `huulong/AppSocial`
- **Repository ID:** `1488241028`
- **License:** Chưa cấu hình
- **Default branch:** `main`
- **Demo:** https://app-social-theta.vercel.app
- **GitHub Pages:** Được cấu hình trong workflow deploy
