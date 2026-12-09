import unittest

from PIL import Image, ImageDraw
from refine_camera_windows import refine


class SlidingWindowTest(unittest.TestCase):
    def check_rails(self, alternate, horizontal=False):
        img = Image.new("L", (100, 100), 255)
        d = ImageDraw.Draw(img)
        for i in range(20, 80):
            shift = alternate and i >= 50
            for k in ([48, 52, 53, 54] if shift else [48, 49, 50, 54]):
                d.point((i, k) if horizontal else (k, i), fill=0)
        a,b = ([10,50],[90,50]) if horizontal else ([50,10],[50,90])
        plan = {"walls":[{"start":a,"end":b}],"sourceExtentMm":[100,100],"openings":[]}
        for _ in range(2):
            refine(img,plan)
        self.assertEqual(len(plan["openings"]), int(alternate))
        if alternate:
            self.assertEqual(plan["openings"][0]["kind"], "window")

    def test_alternating_vertical(self):
        self.check_rails(True)

    def test_alternating_horizontal(self):
        self.check_rails(True, True)

    def test_plain_parallel_lines(self):
        self.check_rails(False)


if __name__ == "__main__":
    unittest.main()
